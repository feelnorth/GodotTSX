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
export class Node3DApi extends GodotPapiObjectProxy {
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
    get position() {
        return this.getProperty("position");
    }
    setPositionProperty(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    setPosition(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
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
    callLookAt(target) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(target));
        return this.callMethod("look_at", callArgs).then(() => undefined);
    }
    onReady(callback) {
        return this.signal("ready").connect(callback);
    }
    onTreeExited(callback) {
        return this.signal("tree_exited").connect(callback);
    }
}
export class Camera3DApi extends GodotPapiObjectProxy {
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
    get position() {
        return this.getProperty("position");
    }
    setPositionProperty(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    setPosition(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    get current() {
        return this.getProperty("current");
    }
    setCurrentProperty(value) {
        return this.setProperty("current", toGeneratedPapiArg(value));
    }
    setCurrent(value) {
        return this.setProperty("current", toGeneratedPapiArg(value));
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
    callLookAt(target) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(target));
        return this.callMethod("look_at", callArgs).then(() => undefined);
    }
    onReady(callback) {
        return this.signal("ready").connect(callback);
    }
    onTreeExited(callback) {
        return this.signal("tree_exited").connect(callback);
    }
}
export class MeshInstance3DApi extends GodotPapiObjectProxy {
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
    get position() {
        return this.getProperty("position");
    }
    setPositionProperty(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    setPosition(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    get mesh() {
        return this.getProperty("mesh").then(ref => wrapGeneratedPapiObject(this.generatedRuntime, ref));
    }
    setMeshProperty(value) {
        return this.setProperty("mesh", toGeneratedPapiArg(value));
    }
    setMesh(value) {
        return this.setProperty("mesh", toGeneratedPapiArg(value));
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
    callLookAt(target) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(target));
        return this.callMethod("look_at", callArgs).then(() => undefined);
    }
    onReady(callback) {
        return this.signal("ready").connect(callback);
    }
    onTreeExited(callback) {
        return this.signal("tree_exited").connect(callback);
    }
}
export class PhysicsBody3DApi extends GodotPapiObjectProxy {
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
    get position() {
        return this.getProperty("position");
    }
    setPositionProperty(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    setPosition(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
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
    callLookAt(target) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(target));
        return this.callMethod("look_at", callArgs).then(() => undefined);
    }
    onReady(callback) {
        return this.signal("ready").connect(callback);
    }
    onTreeExited(callback) {
        return this.signal("tree_exited").connect(callback);
    }
}
export class RigidBody3DApi extends GodotPapiObjectProxy {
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
    get position() {
        return this.getProperty("position");
    }
    setPositionProperty(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    setPosition(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    get mass() {
        return this.getProperty("mass");
    }
    setMassProperty(value) {
        return this.setProperty("mass", toGeneratedPapiArg(value));
    }
    setMass(value) {
        return this.setProperty("mass", toGeneratedPapiArg(value));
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
    callLookAt(target) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(target));
        return this.callMethod("look_at", callArgs).then(() => undefined);
    }
    onReady(callback) {
        return this.signal("ready").connect(callback);
    }
    onTreeExited(callback) {
        return this.signal("tree_exited").connect(callback);
    }
    onBodyEntered(callback) {
        return this.signal("body_entered").connect(callback);
    }
}
export class Area3DApi extends GodotPapiObjectProxy {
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
    get position() {
        return this.getProperty("position");
    }
    setPositionProperty(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    setPosition(value) {
        return this.setProperty("position", toGeneratedPapiArg(value));
    }
    get monitoring() {
        return this.getProperty("monitoring");
    }
    setMonitoringProperty(value) {
        return this.setProperty("monitoring", toGeneratedPapiArg(value));
    }
    setMonitoring(value) {
        return this.setProperty("monitoring", toGeneratedPapiArg(value));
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
    callLookAt(target) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(target));
        return this.callMethod("look_at", callArgs).then(() => undefined);
    }
    onReady(callback) {
        return this.signal("ready").connect(callback);
    }
    onTreeExited(callback) {
        return this.signal("tree_exited").connect(callback);
    }
    onBodyEntered(callback) {
        return this.signal("body_entered").connect(callback);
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
export class Texture2DApi extends GodotPapiObjectProxy {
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
    callGetWidth() {
        const callArgs = [];
        return this.callMethod("get_width", callArgs);
    }
    callGetHeight() {
        const callArgs = [];
        return this.callMethod("get_height", callArgs);
    }
}
export class CompressedTexture2DApi extends GodotPapiObjectProxy {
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
    callGetWidth() {
        const callArgs = [];
        return this.callMethod("get_width", callArgs);
    }
    callGetHeight() {
        const callArgs = [];
        return this.callMethod("get_height", callArgs);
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
export class MaterialApi extends GodotPapiObjectProxy {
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
export class StandardMaterial3DApi extends GodotPapiObjectProxy {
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
    get albedo_color() {
        return this.getProperty("albedo_color");
    }
    setAlbedoColorProperty(value) {
        return this.setProperty("albedo_color", toGeneratedPapiArg(value));
    }
    setAlbedoColor(value) {
        return this.setProperty("albedo_color", toGeneratedPapiArg(value));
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
export class EngineApi extends GodotPapiObjectProxy {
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
    callGetFramesPerSecond() {
        const callArgs = [];
        return this.callMethod("get_frames_per_second", callArgs);
    }
}
export class ProjectSettingsApi extends GodotPapiObjectProxy {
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
    callGetSetting(name) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(name));
        return this.callMethod("get_setting", callArgs);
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
        "className": "Node3D",
        "superClassName": "Node",
        "kind": "node",
        "properties": [
            {
                "name": "name",
                "godotName": "name",
                "type": "String",
                "readOnly": false
            },
            {
                "name": "position",
                "godotName": "position",
                "type": "Vector3",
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
                "name": "lookAt",
                "godotName": "look_at",
                "returnType": "void",
                "argumentTypes": [
                    "Vector3"
                ]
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
        "className": "Camera3D",
        "superClassName": "Node3D",
        "kind": "node",
        "properties": [
            {
                "name": "name",
                "godotName": "name",
                "type": "String",
                "readOnly": false
            },
            {
                "name": "position",
                "godotName": "position",
                "type": "Vector3",
                "readOnly": false
            },
            {
                "name": "current",
                "godotName": "current",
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
                "name": "lookAt",
                "godotName": "look_at",
                "returnType": "void",
                "argumentTypes": [
                    "Vector3"
                ]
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
        "className": "MeshInstance3D",
        "superClassName": "Node3D",
        "kind": "node",
        "properties": [
            {
                "name": "name",
                "godotName": "name",
                "type": "String",
                "readOnly": false
            },
            {
                "name": "position",
                "godotName": "position",
                "type": "Vector3",
                "readOnly": false
            },
            {
                "name": "mesh",
                "godotName": "mesh",
                "type": "Resource",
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
                "name": "lookAt",
                "godotName": "look_at",
                "returnType": "void",
                "argumentTypes": [
                    "Vector3"
                ]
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
        "className": "PhysicsBody3D",
        "superClassName": "Node3D",
        "kind": "node",
        "properties": [
            {
                "name": "name",
                "godotName": "name",
                "type": "String",
                "readOnly": false
            },
            {
                "name": "position",
                "godotName": "position",
                "type": "Vector3",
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
                "name": "lookAt",
                "godotName": "look_at",
                "returnType": "void",
                "argumentTypes": [
                    "Vector3"
                ]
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
        "className": "RigidBody3D",
        "superClassName": "PhysicsBody3D",
        "kind": "node",
        "properties": [
            {
                "name": "name",
                "godotName": "name",
                "type": "String",
                "readOnly": false
            },
            {
                "name": "position",
                "godotName": "position",
                "type": "Vector3",
                "readOnly": false
            },
            {
                "name": "mass",
                "godotName": "mass",
                "type": "float",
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
                "name": "lookAt",
                "godotName": "look_at",
                "returnType": "void",
                "argumentTypes": [
                    "Vector3"
                ]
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
                "name": "bodyEntered",
                "godotName": "body_entered",
                "argumentTypes": [
                    "Node"
                ]
            }
        ]
    },
    {
        "className": "Area3D",
        "superClassName": "Node3D",
        "kind": "node",
        "properties": [
            {
                "name": "name",
                "godotName": "name",
                "type": "String",
                "readOnly": false
            },
            {
                "name": "position",
                "godotName": "position",
                "type": "Vector3",
                "readOnly": false
            },
            {
                "name": "monitoring",
                "godotName": "monitoring",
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
                "name": "lookAt",
                "godotName": "look_at",
                "returnType": "void",
                "argumentTypes": [
                    "Vector3"
                ]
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
                "name": "bodyEntered",
                "godotName": "body_entered",
                "argumentTypes": [
                    "Node"
                ]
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
        "className": "Texture2D",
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
                "name": "getWidth",
                "godotName": "get_width",
                "returnType": "int",
                "argumentTypes": []
            },
            {
                "name": "getHeight",
                "godotName": "get_height",
                "returnType": "int",
                "argumentTypes": []
            }
        ],
        "signals": []
    },
    {
        "className": "CompressedTexture2D",
        "superClassName": "Texture2D",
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
                "name": "getWidth",
                "godotName": "get_width",
                "returnType": "int",
                "argumentTypes": []
            },
            {
                "name": "getHeight",
                "godotName": "get_height",
                "returnType": "int",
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
        "className": "Material",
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
            }
        ],
        "signals": []
    },
    {
        "className": "StandardMaterial3D",
        "superClassName": "Material",
        "kind": "resource",
        "properties": [
            {
                "name": "resource_path",
                "godotName": "resource_path",
                "type": "String",
                "readOnly": false
            },
            {
                "name": "albedo_color",
                "godotName": "albedo_color",
                "type": "Color",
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
        "className": "Engine",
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
                "name": "getFramesPerSecond",
                "godotName": "get_frames_per_second",
                "returnType": "float",
                "argumentTypes": []
            }
        ],
        "signals": []
    },
    {
        "className": "ProjectSettings",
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
                "name": "getSetting",
                "godotName": "get_setting",
                "returnType": "Variant",
                "argumentTypes": [
                    "StringName"
                ]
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
        "inherits": null,
        "kind": "object",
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
        "inherits": "Object",
        "kind": "node",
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
    "Node3D": {
        "className": "Node3D",
        "inherits": "Node",
        "kind": "node",
        "methods": [
            "get_class",
            "to_string",
            "add_child",
            "remove_child",
            "get_node",
            "queue_free",
            "look_at"
        ],
        "properties": [
            "name",
            "position"
        ],
        "signals": [
            "ready",
            "tree_exited"
        ],
        "enums": []
    },
    "Camera3D": {
        "className": "Camera3D",
        "inherits": "Node3D",
        "kind": "node",
        "methods": [
            "get_class",
            "to_string",
            "add_child",
            "remove_child",
            "get_node",
            "queue_free",
            "look_at"
        ],
        "properties": [
            "name",
            "position",
            "current"
        ],
        "signals": [
            "ready",
            "tree_exited"
        ],
        "enums": []
    },
    "MeshInstance3D": {
        "className": "MeshInstance3D",
        "inherits": "Node3D",
        "kind": "node",
        "methods": [
            "get_class",
            "to_string",
            "add_child",
            "remove_child",
            "get_node",
            "queue_free",
            "look_at"
        ],
        "properties": [
            "name",
            "position",
            "mesh"
        ],
        "signals": [
            "ready",
            "tree_exited"
        ],
        "enums": []
    },
    "PhysicsBody3D": {
        "className": "PhysicsBody3D",
        "inherits": "Node3D",
        "kind": "node",
        "methods": [
            "get_class",
            "to_string",
            "add_child",
            "remove_child",
            "get_node",
            "queue_free",
            "look_at"
        ],
        "properties": [
            "name",
            "position"
        ],
        "signals": [
            "ready",
            "tree_exited"
        ],
        "enums": []
    },
    "RigidBody3D": {
        "className": "RigidBody3D",
        "inherits": "PhysicsBody3D",
        "kind": "node",
        "methods": [
            "get_class",
            "to_string",
            "add_child",
            "remove_child",
            "get_node",
            "queue_free",
            "look_at"
        ],
        "properties": [
            "name",
            "position",
            "mass"
        ],
        "signals": [
            "ready",
            "tree_exited",
            "body_entered"
        ],
        "enums": []
    },
    "Area3D": {
        "className": "Area3D",
        "inherits": "Node3D",
        "kind": "node",
        "methods": [
            "get_class",
            "to_string",
            "add_child",
            "remove_child",
            "get_node",
            "queue_free",
            "look_at"
        ],
        "properties": [
            "name",
            "position",
            "monitoring"
        ],
        "signals": [
            "ready",
            "tree_exited",
            "body_entered"
        ],
        "enums": []
    },
    "Control": {
        "className": "Control",
        "inherits": "CanvasItem",
        "kind": "node",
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
        "inherits": "Control",
        "kind": "node",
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
        "inherits": "Control",
        "kind": "node",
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
        "inherits": "Object",
        "kind": "resource",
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
    "Texture2D": {
        "className": "Texture2D",
        "inherits": "Resource",
        "kind": "resource",
        "methods": [
            "get_class",
            "to_string",
            "get_width",
            "get_height"
        ],
        "properties": [
            "resource_path"
        ],
        "signals": [],
        "enums": []
    },
    "CompressedTexture2D": {
        "className": "CompressedTexture2D",
        "inherits": "Texture2D",
        "kind": "resource",
        "methods": [
            "get_class",
            "to_string",
            "get_width",
            "get_height"
        ],
        "properties": [
            "resource_path"
        ],
        "signals": [],
        "enums": []
    },
    "PackedScene": {
        "className": "PackedScene",
        "inherits": "Resource",
        "kind": "resource",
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
    "Material": {
        "className": "Material",
        "inherits": "Resource",
        "kind": "resource",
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
    "StandardMaterial3D": {
        "className": "StandardMaterial3D",
        "inherits": "Material",
        "kind": "resource",
        "methods": [
            "get_class",
            "to_string"
        ],
        "properties": [
            "resource_path",
            "albedo_color"
        ],
        "signals": [],
        "enums": []
    },
    "Engine": {
        "className": "Engine",
        "inherits": "Object",
        "kind": "object",
        "methods": [
            "get_class",
            "to_string",
            "get_frames_per_second"
        ],
        "properties": [],
        "signals": [],
        "enums": []
    },
    "ProjectSettings": {
        "className": "ProjectSettings",
        "inherits": "Object",
        "kind": "object",
        "methods": [
            "get_class",
            "to_string",
            "get_setting"
        ],
        "properties": [],
        "signals": [],
        "enums": []
    },
    "Input": {
        "className": "Input",
        "inherits": "Object",
        "kind": "object",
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
        "inherits": "Object",
        "kind": "object",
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
export const GeneratedGodotInheritanceRegistry = {
    "Object": [
        "Object"
    ],
    "Node": [
        "Node",
        "Object"
    ],
    "Node3D": [
        "Node3D",
        "Node",
        "Object"
    ],
    "Camera3D": [
        "Camera3D",
        "Node3D",
        "Node",
        "Object"
    ],
    "MeshInstance3D": [
        "MeshInstance3D",
        "Node3D",
        "Node",
        "Object"
    ],
    "PhysicsBody3D": [
        "PhysicsBody3D",
        "Node3D",
        "Node",
        "Object"
    ],
    "RigidBody3D": [
        "RigidBody3D",
        "PhysicsBody3D",
        "Node3D",
        "Node",
        "Object"
    ],
    "Area3D": [
        "Area3D",
        "Node3D",
        "Node",
        "Object"
    ],
    "Control": [
        "Control",
        "CanvasItem",
        "Node",
        "Object"
    ],
    "Label": [
        "Label",
        "Control",
        "CanvasItem",
        "Node",
        "Object"
    ],
    "Button": [
        "Button",
        "Control",
        "CanvasItem",
        "Node",
        "Object"
    ],
    "Resource": [
        "Resource",
        "Object"
    ],
    "Texture2D": [
        "Texture2D",
        "Resource",
        "Object"
    ],
    "CompressedTexture2D": [
        "CompressedTexture2D",
        "Texture2D",
        "Resource",
        "Object"
    ],
    "PackedScene": [
        "PackedScene",
        "Resource",
        "Object"
    ],
    "Material": [
        "Material",
        "Resource",
        "Object"
    ],
    "StandardMaterial3D": [
        "StandardMaterial3D",
        "Material",
        "Resource",
        "Object"
    ],
    "Engine": [
        "Engine",
        "Object"
    ],
    "ProjectSettings": [
        "ProjectSettings",
        "Object"
    ],
    "Input": [
        "Input",
        "Object"
    ],
    "Time": [
        "Time",
        "Object"
    ]
};
export const GODOT_GENERATED_CLASS_REGISTRY = {
    "Object": ObjectApi,
    "Node": NodeApi,
    "Node3D": Node3DApi,
    "Camera3D": Camera3DApi,
    "MeshInstance3D": MeshInstance3DApi,
    "PhysicsBody3D": PhysicsBody3DApi,
    "RigidBody3D": RigidBody3DApi,
    "Area3D": Area3DApi,
    "Control": ControlApi,
    "Label": LabelApi,
    "Button": ButtonApi,
    "Resource": ResourceApi,
    "Texture2D": Texture2DApi,
    "CompressedTexture2D": CompressedTexture2DApi,
    "PackedScene": PackedSceneApi,
    "Material": MaterialApi,
    "StandardMaterial3D": StandardMaterial3DApi,
    "Engine": EngineApi,
    "ProjectSettings": ProjectSettingsApi,
    "Input": InputApi,
    "Time": TimeApi,
};
export const GODOT_GENERATED_SINGLETONS = {
    "Engine": "Engine",
    "ProjectSettings": "ProjectSettings",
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
    createNode3D() {
        return this.runtime.createObject("Node3D").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    createCamera3D() {
        return this.runtime.createObject("Camera3D").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    createMeshInstance3D() {
        return this.runtime.createObject("MeshInstance3D").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    createPhysicsBody3D() {
        return this.runtime.createObject("PhysicsBody3D").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    createRigidBody3D() {
        return this.runtime.createObject("RigidBody3D").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    createArea3D() {
        return this.runtime.createObject("Area3D").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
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
    loadTexture2D(resourcePath) {
        return this.runtime.loadResource(resourcePath, "Texture2D").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    loadCompressedTexture2D(resourcePath) {
        return this.runtime.loadResource(resourcePath, "CompressedTexture2D").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    loadPackedScene(resourcePath) {
        return this.runtime.loadResource(resourcePath, "PackedScene").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    loadMaterial(resourcePath) {
        return this.runtime.loadResource(resourcePath, "Material").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    loadStandardMaterial3D(resourcePath) {
        return this.runtime.loadResource(resourcePath, "StandardMaterial3D").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    getEngine() {
        return this.runtime.getSingleton("Engine", "Engine").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    getProjectSettings() {
        return this.runtime.getSingleton("ProjectSettings", "ProjectSettings").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    getInput() {
        return this.runtime.getSingleton("Input", "Input").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    getTime() {
        return this.runtime.getSingleton("Time", "Time").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
}
