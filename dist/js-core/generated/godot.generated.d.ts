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
export declare class ResourceApi extends GodotPapiObjectProxy {
    private readonly generatedRuntime;
    constructor(generatedRuntime: GodotPapiRuntime, ref: ObjectRef);
    get resource_path(): Promise<string>;
    setResourcePathProperty(value: string): Promise<void>;
    setResourcePath(value: string): Promise<void>;
    callGetClass(): Promise<string>;
    callToString(): Promise<string>;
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
export declare const GeneratedGodotClassRegistry: {
    readonly Object: {
        readonly className: "Object";
        readonly methods: readonly ["get_class", "to_string"];
        readonly properties: readonly [];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
    readonly Node: {
        readonly className: "Node";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free"];
        readonly properties: readonly ["name"];
        readonly signals: readonly ["ready", "tree_exited"];
        readonly enums: readonly [];
    };
    readonly Control: {
        readonly className: "Control";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "show", "hide", "grab_focus"];
        readonly properties: readonly ["name", "visible", "modulate", "position", "size"];
        readonly signals: readonly ["ready", "tree_exited", "gui_input"];
        readonly enums: readonly [];
    };
    readonly Label: {
        readonly className: "Label";
        readonly methods: readonly ["get_class", "to_string", "add_child", "remove_child", "get_node", "queue_free", "show", "hide", "grab_focus"];
        readonly properties: readonly ["name", "visible", "modulate", "position", "size", "text"];
        readonly signals: readonly ["ready", "tree_exited", "gui_input"];
        readonly enums: readonly [];
    };
    readonly Button: {
        readonly className: "Button";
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
    readonly Resource: {
        readonly className: "Resource";
        readonly methods: readonly ["get_class", "to_string"];
        readonly properties: readonly ["resource_path"];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
    readonly PackedScene: {
        readonly className: "PackedScene";
        readonly methods: readonly ["get_class", "to_string", "instantiate"];
        readonly properties: readonly ["resource_path"];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
    readonly Input: {
        readonly className: "Input";
        readonly methods: readonly ["get_class", "to_string", "is_action_pressed", "get_vector"];
        readonly properties: readonly [];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
    readonly Time: {
        readonly className: "Time";
        readonly methods: readonly ["get_class", "to_string", "get_ticks_msec"];
        readonly properties: readonly [];
        readonly signals: readonly [];
        readonly enums: readonly [];
    };
};
export declare const GODOT_GENERATED_CLASS_REGISTRY: {
    readonly Object: typeof ObjectApi;
    readonly Node: typeof NodeApi;
    readonly Control: typeof ControlApi;
    readonly Label: typeof LabelApi;
    readonly Button: typeof ButtonApi;
    readonly Resource: typeof ResourceApi;
    readonly PackedScene: typeof PackedSceneApi;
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
    createControl(): Promise<ControlApi>;
    createLabel(): Promise<LabelApi>;
    createButton(): Promise<ButtonApi>;
    loadResource(resourcePath: string): Promise<ResourceApi>;
    loadPackedScene(resourcePath: string): Promise<PackedSceneApi>;
    getResourceLoader(): Promise<GodotPapiObjectProxy>;
    getInput(): Promise<InputApi>;
    getTime(): Promise<TimeApi>;
}
