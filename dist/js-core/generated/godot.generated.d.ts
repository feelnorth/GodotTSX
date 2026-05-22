import { GodotColor, GodotObjectHandle, GodotSignalCallback, GodotVector2, ObjectRef } from "../godot-api.js";
import { GodotPapiObjectProxy, GodotPapiRuntime, GodotPapiSignalConnection, type GodotPapiClassDefinition } from "../puerts-style-runtime.js";
export declare class ObjectApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
}
export declare class NodeApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    get name(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
}
export declare class CanvasItemApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    get name(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get visible(): Promise<boolean>;
    setVisibleProperty(value: boolean): Promise<void>;
    setVisible(value: boolean): Promise<void>;
    get modulate(): Promise<GodotColor>;
    setModulateProperty(value: GodotColor): Promise<void>;
    setModulate(value: GodotColor): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callShow(): Promise<void>;
    callHide(): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
}
export declare class ControlApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    get name(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get visible(): Promise<boolean>;
    setVisibleProperty(value: boolean): Promise<void>;
    setVisible(value: boolean): Promise<void>;
    get modulate(): Promise<GodotColor>;
    setModulateProperty(value: GodotColor): Promise<void>;
    setModulate(value: GodotColor): Promise<void>;
    get position(): Promise<GodotVector2>;
    setPositionProperty(value: GodotVector2): Promise<void>;
    setPosition(value: GodotVector2): Promise<void>;
    get size(): Promise<GodotVector2>;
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
    onReady(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
    onGuiInput(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
}
export declare class LabelApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    get name(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get visible(): Promise<boolean>;
    setVisibleProperty(value: boolean): Promise<void>;
    setVisible(value: boolean): Promise<void>;
    get modulate(): Promise<GodotColor>;
    setModulateProperty(value: GodotColor): Promise<void>;
    setModulate(value: GodotColor): Promise<void>;
    get position(): Promise<GodotVector2>;
    setPositionProperty(value: GodotVector2): Promise<void>;
    setPosition(value: GodotVector2): Promise<void>;
    get size(): Promise<GodotVector2>;
    setSizeProperty(value: GodotVector2): Promise<void>;
    setSize(value: GodotVector2): Promise<void>;
    get text(): Promise<string>;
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
    onReady(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
    onGuiInput(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
}
export declare class ButtonApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    get name(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get visible(): Promise<boolean>;
    setVisibleProperty(value: boolean): Promise<void>;
    setVisible(value: boolean): Promise<void>;
    get modulate(): Promise<GodotColor>;
    setModulateProperty(value: GodotColor): Promise<void>;
    setModulate(value: GodotColor): Promise<void>;
    get position(): Promise<GodotVector2>;
    setPositionProperty(value: GodotVector2): Promise<void>;
    setPosition(value: GodotVector2): Promise<void>;
    get size(): Promise<GodotVector2>;
    setSizeProperty(value: GodotVector2): Promise<void>;
    setSize(value: GodotVector2): Promise<void>;
    get text(): Promise<string>;
    setTextProperty(value: string): Promise<void>;
    setText(value: string): Promise<void>;
    get disabled(): Promise<boolean>;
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
    onReady(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
    onGuiInput(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
    onPressed(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
}
export declare class Node2DApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    get name(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get visible(): Promise<boolean>;
    setVisibleProperty(value: boolean): Promise<void>;
    setVisible(value: boolean): Promise<void>;
    get modulate(): Promise<GodotColor>;
    setModulateProperty(value: GodotColor): Promise<void>;
    setModulate(value: GodotColor): Promise<void>;
    get position(): Promise<GodotVector2>;
    setPositionProperty(value: GodotVector2): Promise<void>;
    setPosition(value: GodotVector2): Promise<void>;
    get rotation(): Promise<number>;
    setRotationProperty(value: number): Promise<void>;
    setRotation(value: number): Promise<void>;
    get scale(): Promise<GodotVector2>;
    setScaleProperty(value: GodotVector2): Promise<void>;
    setScale(value: GodotVector2): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callShow(): Promise<void>;
    callHide(): Promise<void>;
    callLookAt(point: GodotVector2): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
}
export declare class Sprite2DApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    get name(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get visible(): Promise<boolean>;
    setVisibleProperty(value: boolean): Promise<void>;
    setVisible(value: boolean): Promise<void>;
    get modulate(): Promise<GodotColor>;
    setModulateProperty(value: GodotColor): Promise<void>;
    setModulate(value: GodotColor): Promise<void>;
    get position(): Promise<GodotVector2>;
    setPositionProperty(value: GodotVector2): Promise<void>;
    setPosition(value: GodotVector2): Promise<void>;
    get rotation(): Promise<number>;
    setRotationProperty(value: number): Promise<void>;
    setRotation(value: number): Promise<void>;
    get scale(): Promise<GodotVector2>;
    setScaleProperty(value: GodotVector2): Promise<void>;
    setScale(value: GodotVector2): Promise<void>;
    get texture(): Promise<Texture2DApi>;
    setTextureProperty(value: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    setTexture(value: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callAddChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callRemoveChild(node: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): Promise<void>;
    callGetNode(path: string): Promise<NodeApi>;
    callQueueFree(): Promise<void>;
    callShow(): Promise<void>;
    callHide(): Promise<void>;
    callLookAt(point: GodotVector2): Promise<void>;
    onReady(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
}
export declare class ColorRectApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    get name(): Promise<string>;
    setNameProperty(value: string): Promise<void>;
    setName(value: string): Promise<void>;
    get visible(): Promise<boolean>;
    setVisibleProperty(value: boolean): Promise<void>;
    setVisible(value: boolean): Promise<void>;
    get modulate(): Promise<GodotColor>;
    setModulateProperty(value: GodotColor): Promise<void>;
    setModulate(value: GodotColor): Promise<void>;
    get position(): Promise<GodotVector2>;
    setPositionProperty(value: GodotVector2): Promise<void>;
    setPosition(value: GodotVector2): Promise<void>;
    get size(): Promise<GodotVector2>;
    setSizeProperty(value: GodotVector2): Promise<void>;
    setSize(value: GodotVector2): Promise<void>;
    get color(): Promise<GodotColor>;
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
    onReady(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
    onTreeExited(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
    onGuiInput(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
}
export declare class ResourceApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    get resource_path(): Promise<string>;
    setResourcePathProperty(value: string): Promise<void>;
    setResourcePath(value: string): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
}
export declare class Texture2DApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    get resource_path(): Promise<string>;
    setResourcePathProperty(value: string): Promise<void>;
    setResourcePath(value: string): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callGetWidth(): Promise<number>;
    callGetHeight(): Promise<number>;
}
export declare class PackedSceneApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    get resource_path(): Promise<string>;
    setResourcePathProperty(value: string): Promise<void>;
    setResourcePath(value: string): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callInstantiate(): Promise<NodeApi>;
}
export declare class ResourceLoaderApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callLoad(path: string, type_hint?: string): Promise<ResourceApi>;
    callExists(path: string, type_hint?: string): Promise<boolean>;
}
export declare class InputApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callIsActionPressed(action: string): Promise<boolean>;
    callGetVector(negative_x: string, positive_x: string, negative_y: string, positive_y: string): Promise<GodotVector2>;
}
export declare class TimeApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
    callGetTicksMsec(): Promise<number>;
}
export declare const GODOT_GENERATED_PAPI_CLASS_DEFINITIONS: readonly GodotPapiClassDefinition[];
export declare const GODOT_GENERATED_CLASS_REGISTRY: {
    readonly Object: typeof ObjectApi;
    readonly Node: typeof NodeApi;
    readonly CanvasItem: typeof CanvasItemApi;
    readonly Control: typeof ControlApi;
    readonly Label: typeof LabelApi;
    readonly Button: typeof ButtonApi;
    readonly Node2D: typeof Node2DApi;
    readonly Sprite2D: typeof Sprite2DApi;
    readonly ColorRect: typeof ColorRectApi;
    readonly Resource: typeof ResourceApi;
    readonly Texture2D: typeof Texture2DApi;
    readonly PackedScene: typeof PackedSceneApi;
    readonly ResourceLoader: typeof ResourceLoaderApi;
    readonly Input: typeof InputApi;
    readonly Time: typeof TimeApi;
};
export declare const GODOT_GENERATED_SINGLETONS: {
    readonly ResourceLoader: "ResourceLoader";
    readonly Input: "Input";
    readonly Time: "Time";
};
export declare function registerGeneratedGodotClasses(runtime: GodotPapiRuntime): void;
export declare function wrapGeneratedPapiObject<TRef extends GodotPapiObjectProxy = GodotPapiObjectProxy>(runtime: GodotPapiRuntime, value: GodotPapiObjectProxy | ObjectRef | GodotObjectHandle): TRef;
export declare class GeneratedGodotApi {
    private readonly runtime;
    constructor(runtime: GodotPapiRuntime);
    getNode(path: string): Promise<NodeApi>;
    createNode(): Promise<NodeApi>;
    createCanvasItem(): Promise<CanvasItemApi>;
    createControl(): Promise<ControlApi>;
    createLabel(): Promise<LabelApi>;
    createButton(): Promise<ButtonApi>;
    createNode2D(): Promise<Node2DApi>;
    createSprite2D(): Promise<Sprite2DApi>;
    createColorRect(): Promise<ColorRectApi>;
    loadResource(resourcePath: string): Promise<ResourceApi>;
    loadTexture2D(resourcePath: string): Promise<Texture2DApi>;
    loadPackedScene(resourcePath: string): Promise<PackedSceneApi>;
    getResourceLoader(): Promise<ResourceLoaderApi>;
    getInput(): Promise<InputApi>;
    getTime(): Promise<TimeApi>;
}
