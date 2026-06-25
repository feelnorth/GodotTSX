"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GodotJsBehaviourHost = exports.GodotBehaviourRegistry = exports.GodotBehaviour = exports.GodotObjectRef = exports.GodotInputFacade = void 0;
exports.createDefaultBasketballContext = createDefaultBasketballContext;
exports.createGodotBehaviourContext = createGodotBehaviourContext;
exports.createGodotCSNamespace = createGodotCSNamespace;
exports.wrapGodotObject = wrapGodotObject;
exports.vector3 = vector3;
exports.toGodotVariant = toGodotVariant;
exports.dispatchTypedLifecycle = dispatchTypedLifecycle;
const TYPED_METHOD_BASKETBALL_SPAWN_BALL = 5001;
const TYPED_METHOD_BASKETBALL_GET_SHOT_VELOCITY = 5002;
const TYPED_METHOD_BASKETBALL_RECORD_PRESCORE = 5003;
const TYPED_METHOD_BASKETBALL_RECORD_SCORE = 5004;
const TYPED_INPUT_GET_MOUSE_BUTTON_DOWN = 6001;
const TYPED_INPUT_GET_MOUSE_BUTTON_UP = 6002;
const TYPED_INPUT_GET_MOUSE_BUTTON = 6003;
const TYPED_INPUT_GET_TOUCH_COUNT = 6004;
const TYPED_PROPERTY_RIGIDBODY3D_FREEZE = 7001;
const TYPED_PROPERTY_RIGIDBODY3D_LINEAR_VELOCITY = 7002;
const typedObjectMethodIds = {
    spawn_ball: TYPED_METHOD_BASKETBALL_SPAWN_BALL,
    get_shot_velocity: TYPED_METHOD_BASKETBALL_GET_SHOT_VELOCITY,
    record_prescore: TYPED_METHOD_BASKETBALL_RECORD_PRESCORE,
    record_score: TYPED_METHOD_BASKETBALL_RECORD_SCORE,
};
const typedObjectPropertyIds = {
    freeze: TYPED_PROPERTY_RIGIDBODY3D_FREEZE,
    linear_velocity: TYPED_PROPERTY_RIGIDBODY3D_LINEAR_VELOCITY,
};
class GodotInputFacade {
    constructor(bridge) {
        this.bridge = bridge;
    }
    async GetMouseButtonDown(button) {
        return this.bridge.call("typed.input.call", {
            methodId: TYPED_INPUT_GET_MOUSE_BUTTON_DOWN,
            args: [toGodotVariant(button)],
        });
    }
    async GetMouseButtonUp(button) {
        return this.bridge.call("typed.input.call", {
            methodId: TYPED_INPUT_GET_MOUSE_BUTTON_UP,
            args: [toGodotVariant(button)],
        });
    }
    async GetMouseButton(button) {
        return this.bridge.call("typed.input.call", {
            methodId: TYPED_INPUT_GET_MOUSE_BUTTON,
            args: [toGodotVariant(button)],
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
    constructor(bridge, handle, className = "Object") {
        this.bridge = bridge;
        this.handle = handle;
        this.className = className;
    }
    async set(property, value) {
        const propertyId = typedObjectPropertyIds[property];
        if (propertyId === undefined) {
            throw new Error(`JSB_PROPERTY_NOT_BOUND: ${property}`);
        }
        await this.bridge.call("typed.object.set", {
            target: this.handle,
            propertyId,
            value: toGodotVariant(value),
        });
    }
    async get(property) {
        const propertyId = typedObjectPropertyIds[property];
        if (propertyId === undefined) {
            throw new Error(`JSB_PROPERTY_NOT_BOUND: ${property}`);
        }
        return this.bridge.call("typed.object.get", {
            target: this.handle,
            propertyId,
        });
    }
    async call(method, args = []) {
        const methodId = typedObjectMethodIds[method];
        if (methodId === undefined) {
            throw new Error(`JSB_METHOD_NOT_BOUND: ${method}`);
        }
        return this.bridge.call("typed.object.call", {
            target: this.handle,
            methodId,
            args: args.map(toGodotVariant),
        });
    }
    toVariant() {
        return {
            __godotType: "ObjectRef",
            handle: this.handle,
            className: this.className,
        };
    }
}
exports.GodotObjectRef = GodotObjectRef;
class GodotBehaviour {
    constructor(mb, context) {
        this.context = context;
        this._mb = mb;
        this.node = mb;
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
        this.context = createGodotBehaviourContext(bridge, context);
    }
    async dispatchEvent(event) {
        if (event.type === "godot.behaviour.start") {
            return this.startBehaviour(event);
        }
        if (event.type === "godot.behaviour.update") {
            return this.updateBehaviour(event);
        }
        if (event.type === "godot.behaviour.trigger_enter") {
            return this.triggerEnter(event);
        }
        if (event.type === "godot.behaviour.destroy") {
            return this.destroyBehaviour(event);
        }
        return { status: "ignored" };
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
        const instance = factory(mb, this.context);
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
}
exports.GodotJsBehaviourHost = GodotJsBehaviourHost;
function createDefaultBasketballContext(bridge) {
    return {
        bridge,
        CS: createGodotCSNamespace(bridge),
        now: () => Date.now(),
        setTimeout: (callback, ms) => setTimeout(callback, ms),
    };
}
function createGodotBehaviourContext(bridge, options = {}) {
    const defaults = createDefaultBasketballContext(bridge);
    return {
        bridge,
        CS: options.CS ?? defaults.CS,
        now: options.now ?? defaults.now,
        setTimeout: options.setTimeout ?? defaults.setTimeout,
        recordEvent: options.recordEvent,
    };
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
    return new GodotObjectRef(bridge, value.handle, value.className ?? "Object");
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
function normalizeObjectHandle(value, fallbackHandle, fallbackClassName) {
    if (value &&
        typeof value === "object" &&
        value.__godotType === "ObjectRef" &&
        typeof value.handle === "string") {
        const handle = value;
        return {
            __godotType: "ObjectRef",
            handle: handle.handle,
            className: handle.className ?? fallbackClassName,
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
