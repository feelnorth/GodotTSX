"use strict";
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.GodotJsBehaviourHost = exports.GodotBehaviourRegistry = exports.GodotBehaviour = exports.GodotObjectRef = exports.GodotInputFacade = void 0;
exports.dispatchTypedLifecycle = dispatchTypedLifecycle;
exports.createDefaultGodotBehaviourContext = createDefaultGodotBehaviourContext;
exports.createGodotBehaviourContext = createGodotBehaviourContext;
exports.createGodotCSNamespace = createGodotCSNamespace;
exports.wrapGodotObject = wrapGodotObject;
exports.vector3 = vector3;
exports.toGodotVariant = toGodotVariant;
const godot_typed_api_js_1 = require("./godot-typed-api.js");
const godot_runtime_context_js_1 = require("./godot-runtime-context.js");
const TYPED_INPUT_GET_MOUSE_BUTTON_DOWN = 6001;
const TYPED_INPUT_GET_MOUSE_BUTTON_UP = 6002;
const TYPED_INPUT_GET_MOUSE_BUTTON = 6003;
const TYPED_INPUT_GET_TOUCH_COUNT = 6004;
class GodotInputFacade {
    constructor(bridge) {
        this.bridge = bridge;
    }
    async GetMouseButtonDown(button) {
        return this.bridge.call("typed.input.call", {
            methodId: TYPED_INPUT_GET_MOUSE_BUTTON_DOWN,
            args: [button],
        });
    }
    async GetMouseButtonUp(button) {
        return this.bridge.call("typed.input.call", {
            methodId: TYPED_INPUT_GET_MOUSE_BUTTON_UP,
            args: [button],
        });
    }
    async GetMouseButton(button) {
        return this.bridge.call("typed.input.call", {
            methodId: TYPED_INPUT_GET_MOUSE_BUTTON,
            args: [button],
        });
    }
    async getTouchCount() {
        return this.bridge.call("typed.input.call", {
            methodId: TYPED_INPUT_GET_TOUCH_COUNT,
            args: [],
        });
    }
}
exports.GodotInputFacade = GodotInputFacade;
class GodotObjectRef {
    constructor(bridge, handle, className = "Object", typedClassId) {
        this.bridge = bridge;
        this.handle = handle;
        this.className = className;
        this.typedClassId = typedClassId;
    }
    async set(property, value) {
        await this.bridge.call("typed.object.set", {
            target: this.handle,
            property,
            value: toGodotVariant(value),
        });
    }
    async get(property) {
        return this.bridge.call("typed.object.get", {
            target: this.handle,
            property,
        });
    }
    async call(method, args = []) {
        return this.bridge.call("typed.object.call", {
            target: this.handle,
            method,
            args: args.map(toGodotVariant),
        });
    }
    toVariant() {
        const result = {
            __godotType: "ObjectRef",
            handle: this.handle,
            className: this.className,
        };
        if (this.typedClassId !== undefined) {
            return {
                ...result,
                __godotType: "TypedObjectRef",
                typedClassId: this.typedClassId,
                classId: this.typedClassId,
                typedObjectHandle: this.handle,
                objectHandle: this.handle,
            };
        }
        return result;
    }
}
exports.GodotObjectRef = GodotObjectRef;
class GodotBehaviour {
    constructor(node, context) {
        this.node = node;
        this.context = context;
    }
}
exports.GodotBehaviour = GodotBehaviour;
class GodotBehaviourRegistry {
    constructor() {
        this.registeredFactories = {};
    }
    register(name, BehaviourClass) {
        this.registeredFactories[name] = (node, context) => new BehaviourClass(node, context);
        return this;
    }
    get factories() {
        return { ...this.registeredFactories };
    }
}
exports.GodotBehaviourRegistry = GodotBehaviourRegistry;
class GodotJsBehaviourHost {
    constructor(factories, bridge, context) {
        this.factories = factories;
        this.bridge = bridge;
        this.instances = new Map();
        this.runtimeContext = createGodotBehaviourContext(bridge, context);
        (0, godot_runtime_context_js_1.setGodotRuntimeBridge)(this.runtimeContext.typedBridge);
    }
    get context() {
        return this.runtimeContext;
    }
    async dispatchEvent(event) {
        if (event.type === "godot.behaviour.start") {
            return this.startBehaviour(event);
        }
        if (event.type === "godot.behaviour.update") {
            return this.updateBehaviour(event);
        }
        if (event.type === "godot.behaviour.destroy") {
            return this.destroyBehaviour(event);
        }
        if (event.type === "godot.behaviour.trigger_enter") {
            return this.triggerEnter(event);
        }
        return { status: "ignored" };
    }
    receiveEvent(event) {
        if (event.type === "godot.callable") {
            const callbackId = typeof event.payload?.callbackId === "string" ? event.payload.callbackId : "";
            const dispatched = (0, godot_typed_api_js_1.dispatchTypedCallableCallback)({
                callbackId,
                args: Array.isArray(event.payload?.args) ? event.payload.args : [],
            });
            return dispatched !== false
                ? { status: "callable_dispatched", callbackId }
                : { status: "callable_callback_missing", callbackId };
        }
        if (event.type !== "godot.signal") {
            return { status: "ignored" };
        }
        const callbackId = typeof event.payload?.callbackId === "string" ? event.payload.callbackId : "";
        const dispatched = (0, godot_typed_api_js_1.dispatchTypedSignalCallback)({
            callbackId,
            signalName: event.payload?.signalName,
            args: Array.isArray(event.payload?.args) ? event.payload.args : [],
        });
        return dispatched ? { status: "signal_dispatched", callbackId } : { status: "signal_callback_missing", callbackId };
    }
    async dispatchTypedLifecycle(handle, methodId, args = [], metadata = {}) {
        if (methodId === 1) {
            return this.startBehaviour({
                type: "godot.behaviour.start",
                payload: normalizeTypedLifecyclePayload(handle, metadata, args[0]),
            });
        }
        if (methodId === 2) {
            const instance = this.instances.get(handle);
            if (instance && typeof instance._process === "function") {
                await instance._process(Number(args[0] ?? 0));
                return { status: "updated", handle };
            }
            return this.updateBehaviour({
                type: "godot.behaviour.update",
                payload: { handle, delta: Number(args[0] ?? 0) },
            });
        }
        if (methodId === 3) {
            const instance = this.instances.get(handle);
            if (!instance || typeof instance._physics_process !== "function") {
                return { status: "missing_instance", handle };
            }
            await instance._physics_process(Number(args[0] ?? 0));
            return { status: "physics_updated", handle };
        }
        if (methodId === 4) {
            const instance = this.instances.get(handle);
            if (!instance || typeof instance._input !== "function") {
                return { status: "missing_instance", handle };
            }
            await instance._input(args[0]);
            return { status: "input_dispatched", handle };
        }
        if (methodId === 5) {
            return this.destroyBehaviour({
                type: "godot.behaviour.destroy",
                payload: { handle },
            });
        }
        throw new Error(`JSB_METHOD_NOT_BOUND: lifecycle method ${methodId}`);
    }
    getInstance(handle) {
        return this.instances.get(handle);
    }
    get snapshot() {
        return {
            instanceCount: this.instances.size,
            handles: [...this.instances.keys()].sort(),
        };
    }
    async startBehaviour(event) {
        const payload = event.payload ?? {};
        const className = String(payload.className ?? "");
        const handle = String(payload.handle ?? "");
        if (!className || !handle) {
            return { status: "missing_start_payload" };
        }
        const factory = this.factories[className];
        if (typeof factory !== "function") {
            return { status: "missing_factory", handle };
        }
        const objectHandle = normalizeObjectHandle(payload.object, handle, className);
        const mb = wrapGodotObject(this.bridge, objectHandle);
        const instance = factory(mb, this.runtimeContext);
        this.instances.set(handle, instance);
        if (typeof instance.Awake === "function") {
            await instance.Awake();
        }
        if (typeof instance.Start === "function") {
            await instance.Start();
        }
        return { status: "started", handle };
    }
    async updateBehaviour(event) {
        const payload = event.payload ?? {};
        const handle = String(payload.handle ?? "");
        const instance = this.instances.get(handle);
        if (!instance || typeof instance.Update !== "function") {
            return { status: "missing_instance", handle };
        }
        const delta = typeof payload.delta === "number" ? payload.delta : undefined;
        await instance.Update(delta);
        return { status: "updated", handle };
    }
    async destroyBehaviour(event) {
        const payload = event.payload ?? {};
        const handle = String(payload.handle ?? "");
        const instance = this.instances.get(handle);
        if (!instance) {
            return { status: "missing_instance", handle };
        }
        if (typeof instance.OnDestroy === "function") {
            await instance.OnDestroy();
        }
        this.instances.delete(handle);
        return { status: "destroyed", handle };
    }
    async triggerEnter(event) {
        const payload = event.payload ?? {};
        const handle = String(payload.handle ?? "");
        const instance = this.instances.get(handle);
        if (!instance || typeof instance.OnTriggerEnter !== "function") {
            return { status: "missing_instance", handle };
        }
        const other = normalizeObjectHandle(payload.other, "trigger_other", "Object");
        await instance.OnTriggerEnter(wrapGodotObject(this.bridge, other));
        return { status: "triggered", handle };
    }
}
exports.GodotJsBehaviourHost = GodotJsBehaviourHost;
function dispatchTypedLifecycle(instance, methodId, args = []) {
    if (!instance) {
        throw new Error("JSB_OBJECT_DISPOSED: script instance is not registered");
    }
    if (methodId === 1)
        return instance._ready?.() ?? instance.Start?.();
    if (methodId === 2)
        return instance._process?.(Number(args[0] ?? 0)) ?? instance.Update?.(Number(args[0] ?? 0));
    if (methodId === 3)
        return instance._physics_process?.(Number(args[0] ?? 0));
    if (methodId === 4)
        return instance._input?.(args[0]);
    if (methodId === 5)
        return instance.OnDestroy?.();
    throw new Error(`JSB_METHOD_NOT_BOUND: lifecycle method ${methodId}`);
}
function createDefaultGodotBehaviourContext(bridge) {
    const typedBridge = (0, godot_typed_api_js_1.createGodotBridgeTypedBindingBridge)(bridge);
    return {
        bridge,
        typedBridge,
        CS: createGodotCSNamespace(bridge),
        now: () => Date.now(),
        setTimeout: (callback, ms) => {
            const timer = globalThis.setTimeout;
            if (typeof timer === "function") {
                return timer(callback, ms);
            }
            callback();
            return undefined;
        },
    };
}
function createGodotBehaviourContext(bridge, options = {}) {
    const defaults = createDefaultGodotBehaviourContext(bridge);
    const typedBridge = options.typedBridge ?? defaults.typedBridge;
    const context = {
        bridge,
        typedBridge,
        CS: options.CS ?? defaults.CS,
        now: options.now ?? defaults.now,
        setTimeout: options.setTimeout ?? defaults.setTimeout,
        recordEvent: options.recordEvent,
    };
    (0, godot_runtime_context_js_1.setGodotRuntimeBridge)(typedBridge);
    return context;
}
function createGodotCSNamespace(bridge) {
    return {
        Input: new GodotInputFacade(bridge),
    };
}
function wrapGodotObject(bridge, value) {
    if (value instanceof GodotObjectRef) {
        return value;
    }
    return new GodotObjectRef(bridge, value.typedObjectHandle ?? value.objectHandle ?? value.handle, value.className ?? "Object", value.typedClassId ?? value.classId);
}
function vector3(x, y, z) {
    return { __godotType: "Vector3", x, y, z };
}
function toGodotVariant(value) {
    if (value === undefined) {
        return null;
    }
    if (value instanceof GodotObjectRef) {
        return value.toVariant();
    }
    if (Array.isArray(value)) {
        return value.map(toGodotVariant);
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
function normalizeObjectHandle(value, fallbackHandle, fallbackClassName) {
    if (value &&
        typeof value === "object" &&
        (value.__godotType === "ObjectRef" ||
            value.__godotType === "TypedObjectRef") &&
        (typeof value.handle === "string" ||
            typeof value.handle === "number")) {
        const handle = value;
        return {
            __godotType: "ObjectRef",
            handle: handle.typedObjectHandle ?? handle.objectHandle ?? handle.handle,
            className: handle.className ?? fallbackClassName,
            typedClassId: handle.typedClassId ?? handle.classId,
            typedObjectHandle: handle.typedObjectHandle ?? handle.objectHandle,
            objectHandle: handle.objectHandle,
        };
    }
    return {
        __godotType: "ObjectRef",
        handle: fallbackHandle,
        className: fallbackClassName,
    };
}
function normalizeTypedLifecyclePayload(handle, metadata, firstArg) {
    const source = firstArg && typeof firstArg === "object" && !Array.isArray(firstArg)
        ? { ...metadata, ...firstArg }
        : metadata;
    const className = String(source.className ?? source.name ?? "");
    return {
        ...source,
        className,
        handle,
        object: normalizeObjectHandle(source.object, handle, className || "Object"),
    };
}
