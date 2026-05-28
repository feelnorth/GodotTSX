import { GodotPapiObjectProxy } from "../puerts-style-runtime.js";
export class ObjectApi extends GodotPapiObjectProxy {
    constructor(generatedRuntime, ref) {
        super(generatedRuntime, ref);
        this.generatedRuntime = generatedRuntime;
    }
    callGetClass() {
        const callArgs = [];
        return this.callMethod("get_class", callArgs);
    }
    callToString() {
        const callArgs = [];
        return this.callMethod("to_string", callArgs);
    }
}
export class NodeApi extends GodotPapiObjectProxy {
    constructor(generatedRuntime, ref) {
        super(generatedRuntime, ref);
        this.generatedRuntime = generatedRuntime;
    }
    get name() {
        return this.getProperty("name");
    }
    setNameProperty(value) {
        return this.setProperty("name", toGeneratedPapiArg(value));
    }
    setName(value) {
        return this.setProperty("name", toGeneratedPapiArg(value));
    }
    callGetClass() {
        const callArgs = [];
        return this.callMethod("get_class", callArgs);
    }
    callToString() {
        const callArgs = [];
        return this.callMethod("to_string", callArgs);
    }
    callAddChild(node) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(node));
        return this.callMethod("add_child", callArgs).then(() => undefined);
    }
    callRemoveChild(node) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(node));
        return this.callMethod("remove_child", callArgs).then(() => undefined);
    }
    callGetNode(path) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(path));
        return this.callMethod("get_node", callArgs).then(ref => wrapGeneratedPapiObject(this.generatedRuntime, ref));
    }
    callQueueFree() {
        const callArgs = [];
        return this.callMethod("queue_free", callArgs).then(() => undefined);
    }
    onReady(callback) {
        return this.signal("ready").connect(callback);
    }
    onTreeExited(callback) {
        return this.signal("tree_exited").connect(callback);
    }
}
export class ControlApi extends GodotPapiObjectProxy {
    constructor(generatedRuntime, ref) {
        super(generatedRuntime, ref);
        this.generatedRuntime = generatedRuntime;
    }
    get name() {
        return this.getProperty("name");
    }
    setNameProperty(value) {
        return this.setProperty("name", toGeneratedPapiArg(value));
    }
    setName(value) {
        return this.setProperty("name", toGeneratedPapiArg(value));
    }
    get visible() {
        return this.getProperty("visible");
    }
    setVisibleProperty(value) {
        return this.setProperty("visible", toGeneratedPapiArg(value));
    }
    setVisible(value) {
        return this.setProperty("visible", toGeneratedPapiArg(value));
    }
    get modulate() {
        return this.getProperty("modulate");
    }
    setModulateProperty(value) {
        return this.setProperty("modulate", toGeneratedPapiArg(value));
    }
    setModulate(value) {
        return this.setProperty("modulate", toGeneratedPapiArg(value));
    }
    get position() {
        return this.getProperty("position");
    }
    setPositionProperty(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    setPosition(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    get size() {
        return this.getProperty("size");
    }
    setSizeProperty(value) {
        return this.setProperty("size", toGeneratedPapiArg(value));
    }
    setSize(value) {
        return this.setProperty("size", toGeneratedPapiArg(value));
    }
    callGetClass() {
        const callArgs = [];
        return this.callMethod("get_class", callArgs);
    }
    callToString() {
        const callArgs = [];
        return this.callMethod("to_string", callArgs);
    }
    callAddChild(node) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(node));
        return this.callMethod("add_child", callArgs).then(() => undefined);
    }
    callRemoveChild(node) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(node));
        return this.callMethod("remove_child", callArgs).then(() => undefined);
    }
    callGetNode(path) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(path));
        return this.callMethod("get_node", callArgs).then(ref => wrapGeneratedPapiObject(this.generatedRuntime, ref));
    }
    callQueueFree() {
        const callArgs = [];
        return this.callMethod("queue_free", callArgs).then(() => undefined);
    }
    callShow() {
        const callArgs = [];
        return this.callMethod("show", callArgs).then(() => undefined);
    }
    callHide() {
        const callArgs = [];
        return this.callMethod("hide", callArgs).then(() => undefined);
    }
    callGrabFocus() {
        const callArgs = [];
        return this.callMethod("grab_focus", callArgs).then(() => undefined);
    }
    onReady(callback) {
        return this.signal("ready").connect(callback);
    }
    onTreeExited(callback) {
        return this.signal("tree_exited").connect(callback);
    }
    onGuiInput(callback) {
        return this.signal("gui_input").connect(callback);
    }
}
export class LabelApi extends GodotPapiObjectProxy {
    constructor(generatedRuntime, ref) {
        super(generatedRuntime, ref);
        this.generatedRuntime = generatedRuntime;
    }
    get name() {
        return this.getProperty("name");
    }
    setNameProperty(value) {
        return this.setProperty("name", toGeneratedPapiArg(value));
    }
    setName(value) {
        return this.setProperty("name", toGeneratedPapiArg(value));
    }
    get visible() {
        return this.getProperty("visible");
    }
    setVisibleProperty(value) {
        return this.setProperty("visible", toGeneratedPapiArg(value));
    }
    setVisible(value) {
        return this.setProperty("visible", toGeneratedPapiArg(value));
    }
    get modulate() {
        return this.getProperty("modulate");
    }
    setModulateProperty(value) {
        return this.setProperty("modulate", toGeneratedPapiArg(value));
    }
    setModulate(value) {
        return this.setProperty("modulate", toGeneratedPapiArg(value));
    }
    get position() {
        return this.getProperty("position");
    }
    setPositionProperty(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    setPosition(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    get size() {
        return this.getProperty("size");
    }
    setSizeProperty(value) {
        return this.setProperty("size", toGeneratedPapiArg(value));
    }
    setSize(value) {
        return this.setProperty("size", toGeneratedPapiArg(value));
    }
    get text() {
        return this.getProperty("text");
    }
    setTextProperty(value) {
        return this.setProperty("text", toGeneratedPapiArg(value));
    }
    setText(value) {
        return this.setProperty("text", toGeneratedPapiArg(value));
    }
    callGetClass() {
        const callArgs = [];
        return this.callMethod("get_class", callArgs);
    }
    callToString() {
        const callArgs = [];
        return this.callMethod("to_string", callArgs);
    }
    callAddChild(node) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(node));
        return this.callMethod("add_child", callArgs).then(() => undefined);
    }
    callRemoveChild(node) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(node));
        return this.callMethod("remove_child", callArgs).then(() => undefined);
    }
    callGetNode(path) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(path));
        return this.callMethod("get_node", callArgs).then(ref => wrapGeneratedPapiObject(this.generatedRuntime, ref));
    }
    callQueueFree() {
        const callArgs = [];
        return this.callMethod("queue_free", callArgs).then(() => undefined);
    }
    callShow() {
        const callArgs = [];
        return this.callMethod("show", callArgs).then(() => undefined);
    }
    callHide() {
        const callArgs = [];
        return this.callMethod("hide", callArgs).then(() => undefined);
    }
    callGrabFocus() {
        const callArgs = [];
        return this.callMethod("grab_focus", callArgs).then(() => undefined);
    }
    onReady(callback) {
        return this.signal("ready").connect(callback);
    }
    onTreeExited(callback) {
        return this.signal("tree_exited").connect(callback);
    }
    onGuiInput(callback) {
        return this.signal("gui_input").connect(callback);
    }
}
export class ButtonApi extends GodotPapiObjectProxy {
    constructor(generatedRuntime, ref) {
        super(generatedRuntime, ref);
        this.generatedRuntime = generatedRuntime;
    }
    get name() {
        return this.getProperty("name");
    }
    setNameProperty(value) {
        return this.setProperty("name", toGeneratedPapiArg(value));
    }
    setName(value) {
        return this.setProperty("name", toGeneratedPapiArg(value));
    }
    get visible() {
        return this.getProperty("visible");
    }
    setVisibleProperty(value) {
        return this.setProperty("visible", toGeneratedPapiArg(value));
    }
    setVisible(value) {
        return this.setProperty("visible", toGeneratedPapiArg(value));
    }
    get modulate() {
        return this.getProperty("modulate");
    }
    setModulateProperty(value) {
        return this.setProperty("modulate", toGeneratedPapiArg(value));
    }
    setModulate(value) {
        return this.setProperty("modulate", toGeneratedPapiArg(value));
    }
    get position() {
        return this.getProperty("position");
    }
    setPositionProperty(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    setPosition(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    get size() {
        return this.getProperty("size");
    }
    setSizeProperty(value) {
        return this.setProperty("size", toGeneratedPapiArg(value));
    }
    setSize(value) {
        return this.setProperty("size", toGeneratedPapiArg(value));
    }
    get text() {
        return this.getProperty("text");
    }
    setTextProperty(value) {
        return this.setProperty("text", toGeneratedPapiArg(value));
    }
    setText(value) {
        return this.setProperty("text", toGeneratedPapiArg(value));
    }
    get disabled() {
        return this.getProperty("disabled");
    }
    setDisabledProperty(value) {
        return this.setProperty("disabled", toGeneratedPapiArg(value));
    }
    setDisabled(value) {
        return this.setProperty("disabled", toGeneratedPapiArg(value));
    }
    callGetClass() {
        const callArgs = [];
        return this.callMethod("get_class", callArgs);
    }
    callToString() {
        const callArgs = [];
        return this.callMethod("to_string", callArgs);
    }
    callAddChild(node) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(node));
        return this.callMethod("add_child", callArgs).then(() => undefined);
    }
    callRemoveChild(node) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(node));
        return this.callMethod("remove_child", callArgs).then(() => undefined);
    }
    callGetNode(path) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(path));
        return this.callMethod("get_node", callArgs).then(ref => wrapGeneratedPapiObject(this.generatedRuntime, ref));
    }
    callQueueFree() {
        const callArgs = [];
        return this.callMethod("queue_free", callArgs).then(() => undefined);
    }
    callShow() {
        const callArgs = [];
        return this.callMethod("show", callArgs).then(() => undefined);
    }
    callHide() {
        const callArgs = [];
        return this.callMethod("hide", callArgs).then(() => undefined);
    }
    callGrabFocus() {
        const callArgs = [];
        return this.callMethod("grab_focus", callArgs).then(() => undefined);
    }
    onReady(callback) {
        return this.signal("ready").connect(callback);
    }
    onTreeExited(callback) {
        return this.signal("tree_exited").connect(callback);
    }
    onGuiInput(callback) {
        return this.signal("gui_input").connect(callback);
    }
    onPressed(callback) {
        return this.signal("pressed").connect(callback);
    }
}
export class ResourceApi extends GodotPapiObjectProxy {
    constructor(generatedRuntime, ref) {
        super(generatedRuntime, ref);
        this.generatedRuntime = generatedRuntime;
    }
    get resource_path() {
        return this.getProperty("resource_path");
    }
    setResourcePathProperty(value) {
        return this.setProperty("resource_path", toGeneratedPapiArg(value));
    }
    setResourcePath(value) {
        return this.setProperty("resource_path", toGeneratedPapiArg(value));
    }
    callGetClass() {
        const callArgs = [];
        return this.callMethod("get_class", callArgs);
    }
    callToString() {
        const callArgs = [];
        return this.callMethod("to_string", callArgs);
    }
}
export class PackedSceneApi extends GodotPapiObjectProxy {
    constructor(generatedRuntime, ref) {
        super(generatedRuntime, ref);
        this.generatedRuntime = generatedRuntime;
    }
    get resource_path() {
        return this.getProperty("resource_path");
    }
    setResourcePathProperty(value) {
        return this.setProperty("resource_path", toGeneratedPapiArg(value));
    }
    setResourcePath(value) {
        return this.setProperty("resource_path", toGeneratedPapiArg(value));
    }
    callGetClass() {
        const callArgs = [];
        return this.callMethod("get_class", callArgs);
    }
    callToString() {
        const callArgs = [];
        return this.callMethod("to_string", callArgs);
    }
    callInstantiate() {
        const callArgs = [];
        return this.callMethod("instantiate", callArgs).then(ref => wrapGeneratedPapiObject(this.generatedRuntime, ref));
    }
}
export class InputApi extends GodotPapiObjectProxy {
    constructor(generatedRuntime, ref) {
        super(generatedRuntime, ref);
        this.generatedRuntime = generatedRuntime;
    }
    callGetClass() {
        const callArgs = [];
        return this.callMethod("get_class", callArgs);
    }
    callToString() {
        const callArgs = [];
        return this.callMethod("to_string", callArgs);
    }
    callIsActionPressed(action) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(action));
        return this.callMethod("is_action_pressed", callArgs);
    }
    callGetVector(negative_x, positive_x, negative_y, positive_y) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(negative_x));
        callArgs.push(toGeneratedPapiArg(positive_x));
        callArgs.push(toGeneratedPapiArg(negative_y));
        callArgs.push(toGeneratedPapiArg(positive_y));
        return this.callMethod("get_vector", callArgs);
    }
}
export class TimeApi extends GodotPapiObjectProxy {
    constructor(generatedRuntime, ref) {
        super(generatedRuntime, ref);
        this.generatedRuntime = generatedRuntime;
    }
    callGetClass() {
        const callArgs = [];
        return this.callMethod("get_class", callArgs);
    }
    callToString() {
        const callArgs = [];
        return this.callMethod("to_string", callArgs);
    }
    callGetTicksMsec() {
        const callArgs = [];
        return this.callMethod("get_ticks_msec", callArgs);
    }
}
export const GODOT_GENERATED_PAPI_CLASS_DEFINITIONS = [
    {
        "className": "Object",
        "kind": "object",
        "properties": [],
        "methods": [
            {
                "name": "getClass",
                "godotName": "get_class",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "toString",
                "godotName": "to_string",
                "returnType": "String",
                "argumentTypes": []
            }
        ],
        "signals": []
    },
    {
        "className": "Node",
        "superClassName": "Object",
        "kind": "node",
        "properties": [
            {
                "name": "name",
                "godotName": "name",
                "type": "String",
                "readOnly": false
            }
        ],
        "methods": [
            {
                "name": "getClass",
                "godotName": "get_class",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "toString",
                "godotName": "to_string",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "addChild",
                "godotName": "add_child",
                "returnType": "void",
                "argumentTypes": [
                    "Node"
                ]
            },
            {
                "name": "removeChild",
                "godotName": "remove_child",
                "returnType": "void",
                "argumentTypes": [
                    "Node"
                ]
            },
            {
                "name": "getNode",
                "godotName": "get_node",
                "returnType": "Node",
                "argumentTypes": [
                    "NodePath"
                ]
            },
            {
                "name": "queueFree",
                "godotName": "queue_free",
                "returnType": "void",
                "argumentTypes": []
            }
        ],
        "signals": [
            {
                "name": "ready",
                "godotName": "ready",
                "argumentTypes": []
            },
            {
                "name": "treeExited",
                "godotName": "tree_exited",
                "argumentTypes": []
            }
        ]
    },
    {
        "className": "Control",
        "superClassName": "CanvasItem",
        "kind": "node",
        "properties": [
            {
                "name": "name",
                "godotName": "name",
                "type": "String",
                "readOnly": false
            },
            {
                "name": "visible",
                "godotName": "visible",
                "type": "bool",
                "readOnly": false
            },
            {
                "name": "modulate",
                "godotName": "modulate",
                "type": "Color",
                "readOnly": false
            },
            {
                "name": "position",
                "godotName": "position",
                "type": "Vector2",
                "readOnly": false
            },
            {
                "name": "size",
                "godotName": "size",
                "type": "Vector2",
                "readOnly": false
            }
        ],
        "methods": [
            {
                "name": "getClass",
                "godotName": "get_class",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "toString",
                "godotName": "to_string",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "addChild",
                "godotName": "add_child",
                "returnType": "void",
                "argumentTypes": [
                    "Node"
                ]
            },
            {
                "name": "removeChild",
                "godotName": "remove_child",
                "returnType": "void",
                "argumentTypes": [
                    "Node"
                ]
            },
            {
                "name": "getNode",
                "godotName": "get_node",
                "returnType": "Node",
                "argumentTypes": [
                    "NodePath"
                ]
            },
            {
                "name": "queueFree",
                "godotName": "queue_free",
                "returnType": "void",
                "argumentTypes": []
            },
            {
                "name": "show",
                "godotName": "show",
                "returnType": "void",
                "argumentTypes": []
            },
            {
                "name": "hide",
                "godotName": "hide",
                "returnType": "void",
                "argumentTypes": []
            },
            {
                "name": "grabFocus",
                "godotName": "grab_focus",
                "returnType": "void",
                "argumentTypes": []
            }
        ],
        "signals": [
            {
                "name": "ready",
                "godotName": "ready",
                "argumentTypes": []
            },
            {
                "name": "treeExited",
                "godotName": "tree_exited",
                "argumentTypes": []
            },
            {
                "name": "guiInput",
                "godotName": "gui_input",
                "argumentTypes": [
                    "InputEvent"
                ]
            }
        ]
    },
    {
        "className": "Label",
        "superClassName": "Control",
        "kind": "node",
        "properties": [
            {
                "name": "name",
                "godotName": "name",
                "type": "String",
                "readOnly": false
            },
            {
                "name": "visible",
                "godotName": "visible",
                "type": "bool",
                "readOnly": false
            },
            {
                "name": "modulate",
                "godotName": "modulate",
                "type": "Color",
                "readOnly": false
            },
            {
                "name": "position",
                "godotName": "position",
                "type": "Vector2",
                "readOnly": false
            },
            {
                "name": "size",
                "godotName": "size",
                "type": "Vector2",
                "readOnly": false
            },
            {
                "name": "text",
                "godotName": "text",
                "type": "String",
                "readOnly": false
            }
        ],
        "methods": [
            {
                "name": "getClass",
                "godotName": "get_class",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "toString",
                "godotName": "to_string",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "addChild",
                "godotName": "add_child",
                "returnType": "void",
                "argumentTypes": [
                    "Node"
                ]
            },
            {
                "name": "removeChild",
                "godotName": "remove_child",
                "returnType": "void",
                "argumentTypes": [
                    "Node"
                ]
            },
            {
                "name": "getNode",
                "godotName": "get_node",
                "returnType": "Node",
                "argumentTypes": [
                    "NodePath"
                ]
            },
            {
                "name": "queueFree",
                "godotName": "queue_free",
                "returnType": "void",
                "argumentTypes": []
            },
            {
                "name": "show",
                "godotName": "show",
                "returnType": "void",
                "argumentTypes": []
            },
            {
                "name": "hide",
                "godotName": "hide",
                "returnType": "void",
                "argumentTypes": []
            },
            {
                "name": "grabFocus",
                "godotName": "grab_focus",
                "returnType": "void",
                "argumentTypes": []
            }
        ],
        "signals": [
            {
                "name": "ready",
                "godotName": "ready",
                "argumentTypes": []
            },
            {
                "name": "treeExited",
                "godotName": "tree_exited",
                "argumentTypes": []
            },
            {
                "name": "guiInput",
                "godotName": "gui_input",
                "argumentTypes": [
                    "InputEvent"
                ]
            }
        ]
    },
    {
        "className": "Button",
        "superClassName": "Control",
        "kind": "node",
        "properties": [
            {
                "name": "name",
                "godotName": "name",
                "type": "String",
                "readOnly": false
            },
            {
                "name": "visible",
                "godotName": "visible",
                "type": "bool",
                "readOnly": false
            },
            {
                "name": "modulate",
                "godotName": "modulate",
                "type": "Color",
                "readOnly": false
            },
            {
                "name": "position",
                "godotName": "position",
                "type": "Vector2",
                "readOnly": false
            },
            {
                "name": "size",
                "godotName": "size",
                "type": "Vector2",
                "readOnly": false
            },
            {
                "name": "text",
                "godotName": "text",
                "type": "String",
                "readOnly": false
            },
            {
                "name": "disabled",
                "godotName": "disabled",
                "type": "bool",
                "readOnly": false
            }
        ],
        "methods": [
            {
                "name": "getClass",
                "godotName": "get_class",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "toString",
                "godotName": "to_string",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "addChild",
                "godotName": "add_child",
                "returnType": "void",
                "argumentTypes": [
                    "Node"
                ]
            },
            {
                "name": "removeChild",
                "godotName": "remove_child",
                "returnType": "void",
                "argumentTypes": [
                    "Node"
                ]
            },
            {
                "name": "getNode",
                "godotName": "get_node",
                "returnType": "Node",
                "argumentTypes": [
                    "NodePath"
                ]
            },
            {
                "name": "queueFree",
                "godotName": "queue_free",
                "returnType": "void",
                "argumentTypes": []
            },
            {
                "name": "show",
                "godotName": "show",
                "returnType": "void",
                "argumentTypes": []
            },
            {
                "name": "hide",
                "godotName": "hide",
                "returnType": "void",
                "argumentTypes": []
            },
            {
                "name": "grabFocus",
                "godotName": "grab_focus",
                "returnType": "void",
                "argumentTypes": []
            }
        ],
        "signals": [
            {
                "name": "ready",
                "godotName": "ready",
                "argumentTypes": []
            },
            {
                "name": "treeExited",
                "godotName": "tree_exited",
                "argumentTypes": []
            },
            {
                "name": "guiInput",
                "godotName": "gui_input",
                "argumentTypes": [
                    "InputEvent"
                ]
            },
            {
                "name": "pressed",
                "godotName": "pressed",
                "argumentTypes": []
            }
        ]
    },
    {
        "className": "Resource",
        "superClassName": "Object",
        "kind": "resource",
        "properties": [
            {
                "name": "resource_path",
                "godotName": "resource_path",
                "type": "String",
                "readOnly": false
            }
        ],
        "methods": [
            {
                "name": "getClass",
                "godotName": "get_class",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "toString",
                "godotName": "to_string",
                "returnType": "String",
                "argumentTypes": []
            }
        ],
        "signals": []
    },
    {
        "className": "PackedScene",
        "superClassName": "Resource",
        "kind": "resource",
        "properties": [
            {
                "name": "resource_path",
                "godotName": "resource_path",
                "type": "String",
                "readOnly": false
            }
        ],
        "methods": [
            {
                "name": "getClass",
                "godotName": "get_class",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "toString",
                "godotName": "to_string",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "instantiate",
                "godotName": "instantiate",
                "returnType": "Node",
                "argumentTypes": []
            }
        ],
        "signals": []
    },
    {
        "className": "Input",
        "superClassName": "Object",
        "kind": "object",
        "properties": [],
        "methods": [
            {
                "name": "getClass",
                "godotName": "get_class",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "toString",
                "godotName": "to_string",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "isActionPressed",
                "godotName": "is_action_pressed",
                "returnType": "bool",
                "argumentTypes": [
                    "StringName"
                ]
            },
            {
                "name": "getVector",
                "godotName": "get_vector",
                "returnType": "Vector2",
                "argumentTypes": [
                    "StringName",
                    "StringName",
                    "StringName",
                    "StringName"
                ]
            }
        ],
        "signals": []
    },
    {
        "className": "Time",
        "superClassName": "Object",
        "kind": "object",
        "properties": [],
        "methods": [
            {
                "name": "getClass",
                "godotName": "get_class",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "toString",
                "godotName": "to_string",
                "returnType": "String",
                "argumentTypes": []
            },
            {
                "name": "getTicksMsec",
                "godotName": "get_ticks_msec",
                "returnType": "int",
                "argumentTypes": []
            }
        ],
        "signals": []
    }
];
export const GeneratedGodotClassRegistry = {
    "Object": {
        "className": "Object",
        "methods": [
            "get_class",
            "to_string"
        ],
        "properties": [],
        "signals": [],
        "enums": []
    },
    "Node": {
        "className": "Node",
        "methods": [
            "get_class",
            "to_string",
            "add_child",
            "remove_child",
            "get_node",
            "queue_free"
        ],
        "properties": [
            "name"
        ],
        "signals": [
            "ready",
            "tree_exited"
        ],
        "enums": []
    },
    "Control": {
        "className": "Control",
        "methods": [
            "get_class",
            "to_string",
            "add_child",
            "remove_child",
            "get_node",
            "queue_free",
            "show",
            "hide",
            "grab_focus"
        ],
        "properties": [
            "name",
            "visible",
            "modulate",
            "position",
            "size"
        ],
        "signals": [
            "ready",
            "tree_exited",
            "gui_input"
        ],
        "enums": []
    },
    "Label": {
        "className": "Label",
        "methods": [
            "get_class",
            "to_string",
            "add_child",
            "remove_child",
            "get_node",
            "queue_free",
            "show",
            "hide",
            "grab_focus"
        ],
        "properties": [
            "name",
            "visible",
            "modulate",
            "position",
            "size",
            "text"
        ],
        "signals": [
            "ready",
            "tree_exited",
            "gui_input"
        ],
        "enums": []
    },
    "Button": {
        "className": "Button",
        "methods": [
            "get_class",
            "to_string",
            "add_child",
            "remove_child",
            "get_node",
            "queue_free",
            "show",
            "hide",
            "grab_focus"
        ],
        "properties": [
            "name",
            "visible",
            "modulate",
            "position",
            "size",
            "text",
            "disabled"
        ],
        "signals": [
            "ready",
            "tree_exited",
            "gui_input",
            "pressed"
        ],
        "enums": [
            {
                "name": "ActionMode",
                "values": [
                    {
                        "name": "ACTION_MODE_BUTTON_PRESS",
                        "value": 0
                    },
                    {
                        "name": "ACTION_MODE_BUTTON_RELEASE",
                        "value": 1
                    }
                ]
            }
        ]
    },
    "Resource": {
        "className": "Resource",
        "methods": [
            "get_class",
            "to_string"
        ],
        "properties": [
            "resource_path"
        ],
        "signals": [],
        "enums": []
    },
    "PackedScene": {
        "className": "PackedScene",
        "methods": [
            "get_class",
            "to_string",
            "instantiate"
        ],
        "properties": [
            "resource_path"
        ],
        "signals": [],
        "enums": []
    },
    "Input": {
        "className": "Input",
        "methods": [
            "get_class",
            "to_string",
            "is_action_pressed",
            "get_vector"
        ],
        "properties": [],
        "signals": [],
        "enums": []
    },
    "Time": {
        "className": "Time",
        "methods": [
            "get_class",
            "to_string",
            "get_ticks_msec"
        ],
        "properties": [],
        "signals": [],
        "enums": []
    }
};
export const GODOT_GENERATED_CLASS_REGISTRY = {
    "Object": ObjectApi,
    "Node": NodeApi,
    "Control": ControlApi,
    "Label": LabelApi,
    "Button": ButtonApi,
    "Resource": ResourceApi,
    "PackedScene": PackedSceneApi,
    "Input": InputApi,
    "Time": TimeApi,
};
export const GODOT_GENERATED_SINGLETONS = {
    "ResourceLoader": "ResourceLoader",
    "Input": "Input",
    "Time": "Time",
};
export function registerGeneratedGodotClasses(runtime) {
    for (const definition of GODOT_GENERATED_PAPI_CLASS_DEFINITIONS) {
        if (!runtime.classRegistry.has(definition.className)) {
            runtime.defineClass(definition);
        }
    }
}
export function wrapGeneratedPapiObject(runtime, value) {
    const proxy = runtime.wrapObject(value);
    const ApiClass = GODOT_GENERATED_CLASS_REGISTRY[proxy.className];
    if (!ApiClass) {
        return proxy;
    }
    return new ApiClass(runtime, proxy.ref);
}
function toGeneratedPapiArg(value) {
    return value instanceof GodotPapiObjectProxy ? value.toVariant() : value;
}
export class GeneratedGodotApi {
    constructor(runtime) {
        this.runtime = runtime;
        registerGeneratedGodotClasses(runtime);
    }
    getNode(path) {
        return this.runtime.getNode(path, "Node").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    createNode() {
        return this.runtime.createObject("Node").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    createControl() {
        return this.runtime.createObject("Control").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    createLabel() {
        return this.runtime.createObject("Label").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    createButton() {
        return this.runtime.createObject("Button").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    loadResource(resourcePath) {
        return this.runtime.loadResource(resourcePath, "Resource").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    loadPackedScene(resourcePath) {
        return this.runtime.loadResource(resourcePath, "PackedScene").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    getResourceLoader() {
        return this.runtime.getSingleton("ResourceLoader", "ResourceLoader");
    }
    getInput() {
        return this.runtime.getSingleton("Input", "Input").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    getTime() {
        return this.runtime.getSingleton("Time", "Time").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
}
