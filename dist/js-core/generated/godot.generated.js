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
export class CanvasItemApi extends GodotPapiObjectProxy {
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
export class Node2DApi extends GodotPapiObjectProxy {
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
    get rotation() {
        return this.getProperty("rotation");
    }
    setRotationProperty(value) {
        return this.setProperty("rotation", toGeneratedPapiArg(value));
    }
    setRotation(value) {
        return this.setProperty("rotation", toGeneratedPapiArg(value));
    }
    get scale() {
        return this.getProperty("scale");
    }
    setScaleProperty(value) {
        return this.setProperty("scale", toGeneratedPapiArg(value));
    }
    setScale(value) {
        return this.setProperty("scale", toGeneratedPapiArg(value));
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
    callLookAt(point) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(point));
        return this.callMethod("look_at", callArgs).then(() => undefined);
    }
    onReady(callback) {
        return this.signal("ready").connect(callback);
    }
    onTreeExited(callback) {
        return this.signal("tree_exited").connect(callback);
    }
}
export class Sprite2DApi extends GodotPapiObjectProxy {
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
    get rotation() {
        return this.getProperty("rotation");
    }
    setRotationProperty(value) {
        return this.setProperty("rotation", toGeneratedPapiArg(value));
    }
    setRotation(value) {
        return this.setProperty("rotation", toGeneratedPapiArg(value));
    }
    get scale() {
        return this.getProperty("scale");
    }
    setScaleProperty(value) {
        return this.setProperty("scale", toGeneratedPapiArg(value));
    }
    setScale(value) {
        return this.setProperty("scale", toGeneratedPapiArg(value));
    }
    get texture() {
        return this.getProperty("texture").then(ref => wrapGeneratedPapiObject(this.generatedRuntime, ref));
    }
    setTextureProperty(value) {
        return this.setProperty("texture", toGeneratedPapiArg(value));
    }
    setTexture(value) {
        return this.setProperty("texture", toGeneratedPapiArg(value));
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
    callLookAt(point) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(point));
        return this.callMethod("look_at", callArgs).then(() => undefined);
    }
    onReady(callback) {
        return this.signal("ready").connect(callback);
    }
    onTreeExited(callback) {
        return this.signal("tree_exited").connect(callback);
    }
}
export class ColorRectApi extends GodotPapiObjectProxy {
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
    get color() {
        return this.getProperty("color");
    }
    setColorProperty(value) {
        return this.setProperty("color", toGeneratedPapiArg(value));
    }
    setColor(value) {
        return this.setProperty("color", toGeneratedPapiArg(value));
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
export class ResourceLoaderApi extends GodotPapiObjectProxy {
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
    callLoad(path, type_hint) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(path));
        if (type_hint !== undefined) {
            callArgs.push(toGeneratedPapiArg(type_hint));
        }
        return this.callMethod("load", callArgs).then(ref => wrapGeneratedPapiObject(this.generatedRuntime, ref));
    }
    callExists(path, type_hint) {
        const callArgs = [];
        callArgs.push(toGeneratedPapiArg(path));
        if (type_hint !== undefined) {
            callArgs.push(toGeneratedPapiArg(type_hint));
        }
        return this.callMethod("exists", callArgs);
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
        "className": "CanvasItem",
        "superClassName": "Node",
        "kind": "node",
        "properties": [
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
            }
        ],
        "methods": [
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
            }
        ],
        "signals": []
    },
    {
        "className": "Control",
        "superClassName": "CanvasItem",
        "kind": "node",
        "properties": [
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
                "name": "grabFocus",
                "godotName": "grab_focus",
                "returnType": "void",
                "argumentTypes": []
            }
        ],
        "signals": [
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
                "name": "text",
                "godotName": "text",
                "type": "String",
                "readOnly": false
            }
        ],
        "methods": [],
        "signals": []
    },
    {
        "className": "Button",
        "superClassName": "Control",
        "kind": "node",
        "properties": [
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
        "methods": [],
        "signals": [
            {
                "name": "pressed",
                "godotName": "pressed",
                "argumentTypes": []
            }
        ]
    },
    {
        "className": "Node2D",
        "superClassName": "CanvasItem",
        "kind": "node",
        "properties": [
            {
                "name": "position",
                "godotName": "position",
                "type": "Vector2",
                "readOnly": false
            },
            {
                "name": "rotation",
                "godotName": "rotation",
                "type": "float",
                "readOnly": false
            },
            {
                "name": "scale",
                "godotName": "scale",
                "type": "Vector2",
                "readOnly": false
            }
        ],
        "methods": [
            {
                "name": "lookAt",
                "godotName": "look_at",
                "returnType": "void",
                "argumentTypes": [
                    "Vector2"
                ]
            }
        ],
        "signals": []
    },
    {
        "className": "Sprite2D",
        "superClassName": "Node2D",
        "kind": "node",
        "properties": [
            {
                "name": "texture",
                "godotName": "texture",
                "type": "Texture2D",
                "readOnly": false
            }
        ],
        "methods": [],
        "signals": []
    },
    {
        "className": "ColorRect",
        "superClassName": "Control",
        "kind": "node",
        "properties": [
            {
                "name": "color",
                "godotName": "color",
                "type": "Color",
                "readOnly": false
            }
        ],
        "methods": [],
        "signals": []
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
        "methods": [],
        "signals": []
    },
    {
        "className": "Texture2D",
        "superClassName": "Resource",
        "kind": "resource",
        "properties": [],
        "methods": [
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
        "properties": [],
        "methods": [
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
        "className": "ResourceLoader",
        "superClassName": "Object",
        "kind": "object",
        "properties": [],
        "methods": [
            {
                "name": "load",
                "godotName": "load",
                "returnType": "Resource",
                "argumentTypes": [
                    "String",
                    "String"
                ]
            },
            {
                "name": "exists",
                "godotName": "exists",
                "returnType": "bool",
                "argumentTypes": [
                    "String",
                    "String"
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
                "name": "getTicksMsec",
                "godotName": "get_ticks_msec",
                "returnType": "int",
                "argumentTypes": []
            }
        ],
        "signals": []
    }
];
export const GODOT_GENERATED_CLASS_REGISTRY = {
    "Object": ObjectApi,
    "Node": NodeApi,
    "CanvasItem": CanvasItemApi,
    "Control": ControlApi,
    "Label": LabelApi,
    "Button": ButtonApi,
    "Node2D": Node2DApi,
    "Sprite2D": Sprite2DApi,
    "ColorRect": ColorRectApi,
    "Resource": ResourceApi,
    "Texture2D": Texture2DApi,
    "PackedScene": PackedSceneApi,
    "ResourceLoader": ResourceLoaderApi,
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
    createCanvasItem() {
        return this.runtime.createObject("CanvasItem").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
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
    createNode2D() {
        return this.runtime.createObject("Node2D").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    createSprite2D() {
        return this.runtime.createObject("Sprite2D").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    createColorRect() {
        return this.runtime.createObject("ColorRect").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    loadResource(resourcePath) {
        return this.runtime.loadResource(resourcePath, "Resource").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    loadTexture2D(resourcePath) {
        return this.runtime.loadResource(resourcePath, "Texture2D").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    loadPackedScene(resourcePath) {
        return this.runtime.loadResource(resourcePath, "PackedScene").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    getResourceLoader() {
        return this.runtime.getSingleton("ResourceLoader", "ResourceLoader").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    getInput() {
        return this.runtime.getSingleton("Input", "Input").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
    getTime() {
        return this.runtime.getSingleton("Time", "Time").then(ref => wrapGeneratedPapiObject(this.runtime, ref));
    }
}
