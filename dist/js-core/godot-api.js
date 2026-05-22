import { createBridgeCommand } from "./bridge-protocol.js";
let nextRequestId = 1;
let nextHandleId = 1;
let nextCallbackId = 1;
export function Vector2(x, y) {
    return { __godotType: "Vector2", x, y };
}
export function Vector2i(x, y) {
    return { __godotType: "Vector2i", x, y };
}
export function Vector3(x, y, z) {
    return { __godotType: "Vector3", x, y, z };
}
export function Vector3i(x, y, z) {
    return { __godotType: "Vector3i", x, y, z };
}
export function Vector4(x, y, z, w) {
    return { __godotType: "Vector4", x, y, z, w };
}
export function Vector4i(x, y, z, w) {
    return { __godotType: "Vector4i", x, y, z, w };
}
export function Rect2(x, y, width, height) {
    return { __godotType: "Rect2", position: Vector2(x, y), size: Vector2(width, height) };
}
export function Rect2i(x, y, width, height) {
    return { __godotType: "Rect2i", position: Vector2i(x, y), size: Vector2i(width, height) };
}
export function Color(r, g, b, a = 1) {
    return { __godotType: "Color", r, g, b, a };
}
export function Quaternion(x, y, z, w) {
    return { __godotType: "Quaternion", x, y, z, w };
}
export function Plane(normal, d) {
    return { __godotType: "Plane", normal, d };
}
export function Basis(x, y, z) {
    return { __godotType: "Basis", x, y, z };
}
export function Transform2D(x, y, origin) {
    return { __godotType: "Transform2D", x, y, origin };
}
export function Transform3D(basis, origin) {
    return { __godotType: "Transform3D", basis, origin };
}
export function Projection(x, y, z, w) {
    return { __godotType: "Projection", x, y, z, w };
}
export function RID(id = 0, valid = id !== 0) {
    return { __godotType: "RID", id, valid };
}
export function CallableVariant(target, method) {
    const normalizedTarget = target instanceof ObjectRef ? target.toVariant() : target;
    return { __godotType: "Callable", target: normalizedTarget, method };
}
export function SignalVariant(target, signalName) {
    const normalizedTarget = target instanceof ObjectRef ? target.toVariant() : target;
    return { __godotType: "Signal", target: normalizedTarget, signalName };
}
export function toGodotVariant(value) {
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
        return value;
    }
    if (value && typeof value === "object") {
        const result = {};
        for (const [key, item] of Object.entries(value)) {
            result[key] = toGodotVariant(item);
        }
        return result;
    }
    return value;
}
export class GodotApiError extends Error {
    constructor(message, operation, requestId, errorCode = "godot_api_error", details) {
        super(message);
        this.operation = operation;
        this.requestId = requestId;
        this.errorCode = errorCode;
        this.details = details;
        this.name = "GodotApiError";
    }
}
export class GodotApiClient {
    constructor(host) {
        this.host = host;
        this.callbacks = new Map();
    }
    async getNode(path) {
        const handle = this.createHandle("Node");
        const value = await this.callApi("papi.node.get", { path, handle: handle.handle, typeHint: "Node" });
        return this.wrapObjectHandle(value, "Node");
    }
    async createNode(className) {
        const handle = this.createHandle(className);
        const value = await this.callApi("papi.class.create", {
            className,
            handle: handle.handle,
            args: [],
        });
        return this.wrapObjectHandle(value, className);
    }
    async loadResource(path, typeHint = "Resource") {
        const handle = this.createHandle(typeHint);
        const value = await this.callApi("papi.resource.load", {
            path,
            typeHint,
            handle: handle.handle,
        });
        return this.wrapObjectHandle(value, typeHint);
    }
    async instantiateScene(path) {
        const handle = this.createHandle("Node");
        const value = await this.callApi("papi.scene.instantiate", {
            path,
            handle: handle.handle,
        });
        return this.wrapObjectHandle(value, value.className ?? "Node");
    }
    async getSingleton(name, typeHint = name) {
        const handle = this.createHandle(typeHint);
        const value = await this.callApi("papi.singleton.get", {
            name,
            typeHint,
            handle: handle.handle,
        });
        return this.wrapObjectHandle(value, typeHint);
    }
    async getSceneTree() {
        const handle = this.createHandle("SceneTree");
        const value = await this.callApi("papi.node.get_tree", {
            handle: handle.handle,
        });
        return this.wrapObjectHandle(value, "SceneTree");
    }
    async changeSceneToFile(path) {
        await this.callApi("papi.scene.change_to_file", { path });
    }
    async reloadCurrentScene() {
        await this.callApi("papi.scene.reload_current", {});
    }
    async set(target, property, value) {
        await this.callApi("papi.object.set", {
            target: target.handle,
            property,
            value,
        });
    }
    async get(target, property) {
        return this.callApi("papi.object.get", {
            target: target.handle,
            property,
        });
    }
    async call(target, method, args = []) {
        return this.callApi("papi.object.call", {
            target: target.handle,
            method,
            args,
        });
    }
    async release(target) {
        await this.callApi("papi.object.release", {
            target: target.handle,
        });
        this.removeCallbacksForTarget(target);
    }
    async isValid(target) {
        return this.callApi("papi.object.is_valid", {
            target: target.handle,
        });
    }
    async connectSignal(target, signalName, callback) {
        return this.connectSignalWithOperation(target, signalName, callback);
    }
    async connectSignalWithOperation(target, signalName, callback, operation = "papi.signal.connect") {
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
    async connectSignalRef(target, signalName, callback) {
        return this.connectSignalRefWithOperation(target, signalName, callback);
    }
    async connectSignalRefWithOperation(target, signalName, callback, connectOperation = "papi.signal.connect", disconnectOperation = "papi.signal.disconnect") {
        const callbackId = await this.connectSignalWithOperation(target, signalName, callback, connectOperation);
        return new SignalConnection(this, target, signalName, callbackId, disconnectOperation);
    }
    async disconnectSignal(callbackId) {
        return this.disconnectSignalWithOperation(callbackId);
    }
    async disconnectSignalWithOperation(callbackId, operation = "papi.signal.disconnect") {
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
    handleSignalEvent(event) {
        const registration = this.callbacks.get(event.callbackId);
        if (!registration) {
            return false;
        }
        registration.callback(event);
        return true;
    }
    async callApi(op, params) {
        const request = {
            requestId: `api_${nextRequestId}`,
            op,
            params: this.normalizeParams(params),
        };
        nextRequestId += 1;
        const command = createBridgeCommand("api_call", request);
        const result = await this.host.send(command);
        if (!result.ok) {
            throw new GodotApiError(result.error ?? `Godot API call failed: ${op}`, op, request.requestId, result.errorCode ?? "godot_api_error", result.details);
        }
        return result.value;
    }
    wrapObjectHandle(value, fallbackClass = "Object") {
        const className = value.className ?? fallbackClass;
        switch (className) {
            case "SceneTree":
                return new SceneTreeRef(this, value.handle, className);
            case "PackedScene":
                return new PackedSceneRef(this, value.handle, className);
            case "Resource":
            case "Texture2D":
                return new ResourceRef(this, value.handle, className);
            case "Label":
                return new LabelRef(this, value.handle, className);
            case "Button":
                return new ButtonRef(this, value.handle, className);
            case "ColorRect":
                return new ColorRectRef(this, value.handle, className);
            case "Node":
            case "CanvasItem":
            case "Control":
            case "Node2D":
            case "Sprite2D":
                return new NodeRef(this, value.handle, className);
            default:
                return new ObjectRef(this, value.handle, className);
        }
    }
    createHandle(className) {
        const handle = `obj_${nextHandleId}`;
        nextHandleId += 1;
        return { __godotType: "ObjectRef", handle, className };
    }
    normalizeParams(params) {
        const normalized = {};
        for (const [key, value] of Object.entries(params)) {
            normalized[key] = toGodotVariant(value);
        }
        return normalized;
    }
    removeCallbacksForTarget(target) {
        for (const [callbackId, registration] of this.callbacks.entries()) {
            if (registration.target.handle === target.handle) {
                this.callbacks.delete(callbackId);
            }
        }
    }
}
export class ObjectRef {
    constructor(client, handle, className) {
        this.client = client;
        this.handle = handle;
        this.className = className;
    }
    toVariant() {
        return { __godotType: "ObjectRef", handle: this.handle, className: this.className };
    }
    equals(other) {
        return this.handle === ("handle" in other ? other.handle : "");
    }
    set(property, value) {
        return this.client.set(this, property, value);
    }
    get(property) {
        return this.client.get(this, property);
    }
    call(method, args = []) {
        return this.client.call(this, method, args);
    }
    release() {
        return this.client.release(this);
    }
    isValid() {
        return this.client.isValid(this);
    }
    connect(signalName, callback) {
        return this.client.connectSignal(this, signalName, callback);
    }
    connectRef(signalName, callback) {
        return this.client.connectSignalRef(this, signalName, callback);
    }
}
export class SignalConnection {
    constructor(client, target, signalName, callbackId, disconnectOperation = "papi.signal.disconnect") {
        this.client = client;
        this.target = target;
        this.signalName = signalName;
        this.callbackId = callbackId;
        this.disconnectOperation = disconnectOperation;
    }
    disconnect() {
        return this.client.disconnectSignalWithOperation(this.callbackId, this.disconnectOperation);
    }
}
export class ResourceRef extends ObjectRef {
    get resourcePath() {
        return this.get("resource_path");
    }
}
export class PackedSceneRef extends ResourceRef {
    async instantiate() {
        const value = await this.call("instantiate");
        return this.client.wrapObjectHandle(value, value.className ?? "Node");
    }
}
export class SingletonRef extends ObjectRef {
}
export class SceneTreeRef extends ObjectRef {
    changeSceneToFile(path) {
        return this.client.changeSceneToFile(path);
    }
    reloadCurrentScene() {
        return this.client.reloadCurrentScene();
    }
}
export class NodeRef extends ObjectRef {
    addChild(child) {
        return this.call("add_child", [child]).then(() => undefined);
    }
    removeChild(child) {
        return this.call("remove_child", [child]).then(() => undefined);
    }
    async getNode(path) {
        const value = await this.call("get_node", [path]);
        return this.client.wrapObjectHandle(value, value.className ?? "Node");
    }
    async getChild(index) {
        const handle = `child_${this.handle}_${index}_${Date.now()}`;
        const value = await this.client.callApi("papi.node.get_child", {
            parent: this.handle,
            index,
            handle,
        });
        return this.client.wrapObjectHandle(value, value.className ?? "Node");
    }
    async getParent() {
        const handle = `parent_${this.handle}_${Date.now()}`;
        const value = await this.client.callApi("papi.node.get_parent", {
            child: this.handle,
            handle,
        });
        return this.client.wrapObjectHandle(value, value.className ?? "Node");
    }
    getTree() {
        return this.client.getSceneTree();
    }
    queueFree() {
        return this.call("queue_free", []).then(() => undefined);
    }
    setName(name) {
        return this.set("name", name);
    }
    setVisible(visible) {
        return this.set("visible", visible);
    }
    setPosition(x, y) {
        return this.set("position", Vector2(x, y));
    }
}
export class LabelRef extends NodeRef {
    setText(text) {
        return this.set("text", text);
    }
}
export class ButtonRef extends NodeRef {
    setText(text) {
        return this.set("text", text);
    }
    setDisabled(disabled) {
        return this.set("disabled", disabled);
    }
    onPressed(callback) {
        return this.connect("pressed", callback);
    }
}
export class ColorRectRef extends NodeRef {
    setColor(r, g, b, a = 1) {
        return this.set("color", Color(r, g, b, a));
    }
}
export function createGodotApiClient(host) {
    return new GodotApiClient(host);
}
