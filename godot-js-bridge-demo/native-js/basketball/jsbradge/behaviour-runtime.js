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
const godot_typed_generated_js_1 = require("./generated/godot.typed.generated.js");
class GodotInputFacade {
    constructor() {
        this.downState = new Map();
        this.upState = new Map();
    }
    async GetMouseButtonDown(button) {
        const pressed = godot_typed_generated_js_1.Input.isMouseButtonPressed(button);
        const previous = this.downState.get(button) ?? false;
        this.downState.set(button, pressed);
        return pressed && !previous;
    }
    async GetMouseButtonUp(button) {
        const pressed = godot_typed_generated_js_1.Input.isMouseButtonPressed(button);
        const previous = this.upState.get(button) ?? false;
        this.upState.set(button, pressed);
        return !pressed && previous;
    }
    async GetMouseButton(button) {
        return godot_typed_generated_js_1.Input.isMouseButtonPressed(button);
    }
    async getTouchCount() {
        return 0;
    }
}
exports.GodotInputFacade = GodotInputFacade;
class GodotObjectRef {
    constructor(nativeObject) {
        this.nativeObject = nativeObject;
        if (!isNativeTypedGodotObject(nativeObject)) {
            throw new TypeError("GodotObjectRef requires an engine-returned NativeTypedGodotObject.");
        }
    }
    get className() {
        const constructorName = this.nativeObject.constructor?.name;
        return typeof constructorName === "string" && constructorName.length > 0
            ? constructorName
            : "Object";
    }
    get handle() {
        const candidate = this.nativeObject;
        for (const value of [candidate.typedObjectHandle, candidate.objectHandle, candidate.handle]) {
            if (typeof value === "string" || typeof value === "number")
                return value;
        }
        if (typeof candidate.getInstanceId === "function") {
            const value = candidate.getInstanceId();
            if (typeof value === "string" || typeof value === "number")
                return value;
        }
        return "";
    }
    get typedClassId() {
        const record = this.nativeObject;
        if (typeof record.typedClassId === "number")
            return record.typedClassId;
        return typeof record.classId === "number" ? record.classId : undefined;
    }
    async set(property, value) {
        const target = this.nativeObject;
        const converted = toGodotVariant(value);
        const directProperty = toCamelCase(property);
        const setter = target[`set${capitalize(directProperty)}`];
        if (typeof setter === "function") {
            setter.call(this.nativeObject, converted);
            return;
        }
        target[directProperty] = converted;
    }
    async get(property) {
        const target = this.nativeObject;
        const directProperty = toCamelCase(property);
        const getter = target[`get${capitalize(directProperty)}`];
        return (typeof getter === "function"
            ? getter.call(this.nativeObject)
            : target[directProperty]);
    }
    async call(method, args = []) {
        const target = this.nativeObject;
        const directMethod = target[method] ?? target[toCamelCase(method)];
        if (typeof directMethod !== "function") {
            throw new TypeError(`JSB_METHOD_NOT_BOUND: ${this.className}.${method}`);
        }
        return directMethod.apply(this.nativeObject, args.map(toGodotVariant));
    }
    toVariant() {
        return this.nativeObject;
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
    constructor(factories, context = {}) {
        this.factories = factories;
        this.instances = new Map();
        this.startedHandles = new Set();
        this.runtimeContext = createGodotBehaviourContext(context);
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
            const existing = this.instances.get(handle);
            if (existing) {
                return this.startRegisteredBehaviour(handle, existing);
            }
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
            const instance = this.instances.get(handle);
            if (!instance) {
                return { status: "missing_instance", handle };
            }
            if (typeof instance._exit_tree === "function") {
                await instance._exit_tree();
            }
            else if (typeof instance.OnExitTree === "function") {
                await instance.OnExitTree();
            }
            return { status: "exited_tree", handle };
        }
        throw new Error(`JSB_METHOD_NOT_BOUND: lifecycle method ${methodId}`);
    }
    /**
     * Register a native Godot ScriptInstance without running a lifecycle hook.
     *
     * Native ScriptLanguage drives `_ready`/`Start` through
     * `dispatchTypedLifecycle`. Keeping construction separate from lifecycle
     * dispatch prevents a CommonJS bundle from running `Start` twice (once at
     * registration and once for Godot's READY notification).
     */
    registerTypedInstance(handle, metadata = {}) {
        return this.registerBehaviourInstance(normalizeTypedLifecyclePayload(handle, metadata, undefined));
    }
    async unregisterTypedInstance(handle) {
        return this.destroyBehaviour({
            type: "godot.behaviour.destroy",
            payload: { handle },
        });
    }
    getInstance(handle) {
        return this.instances.get(handle);
    }
    get snapshot() {
        return {
            instanceCount: this.instances.size,
            handles: [...this.instances.keys()].sort(),
            startedInstanceCount: this.startedHandles.size,
            startedHandles: [...this.startedHandles].sort(),
        };
    }
    async startBehaviour(event) {
        const payload = event.payload ?? {};
        const handle = String(payload.handle ?? "");
        const registration = this.registerBehaviourInstance(payload);
        if (registration.status !== "registered") {
            return registration;
        }
        const instance = this.instances.get(handle);
        if (!instance) {
            return { status: "missing_instance", handle };
        }
        return this.startRegisteredBehaviour(handle, instance, false);
    }
    async startRegisteredBehaviour(handle, instance, preferReadyHook = true) {
        if (this.startedHandles.has(handle)) {
            return { status: "already_started", handle };
        }
        if (typeof instance.Awake === "function") {
            await instance.Awake();
        }
        if (preferReadyHook && typeof instance._ready === "function") {
            await instance._ready();
        }
        else if (typeof instance.Start === "function") {
            await instance.Start();
        }
        this.startedHandles.add(handle);
        return { status: "started", handle };
    }
    registerBehaviourInstance(payload) {
        const className = String(payload.className ?? "");
        const handle = String(payload.handle ?? "");
        if (!className || !handle) {
            return { status: "missing_start_payload", handle: handle || undefined };
        }
        if (this.instances.has(handle)) {
            return { status: "already_registered", handle };
        }
        const factory = this.factories[className];
        if (typeof factory !== "function") {
            return { status: "missing_factory", handle };
        }
        const mb = wrapBehaviourObject(payload.object);
        const instance = factory(mb, this.runtimeContext);
        this.instances.set(handle, instance);
        return { status: "registered", handle };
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
        try {
            if (typeof instance.OnDestroy === "function") {
                await instance.OnDestroy();
            }
        }
        finally {
            this.startedHandles.delete(handle);
            this.instances.delete(handle);
        }
        return { status: "destroyed", handle };
    }
    async triggerEnter(event) {
        const payload = event.payload ?? {};
        const handle = String(payload.handle ?? "");
        const instance = this.instances.get(handle);
        if (!instance || typeof instance.OnTriggerEnter !== "function") {
            return { status: "missing_instance", handle };
        }
        const other = wrapBehaviourObject(payload.other);
        await instance.OnTriggerEnter(other);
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
        return instance._exit_tree?.() ?? instance.OnExitTree?.();
    throw new Error(`JSB_METHOD_NOT_BOUND: lifecycle method ${methodId}`);
}
function createDefaultGodotBehaviourContext() {
    const typedBridge = (0, godot_typed_api_js_1.createGlobalTypedBindingBridge)();
    return {
        typedBridge,
        CS: createGodotCSNamespace(),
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
function createGodotBehaviourContext(options = {}) {
    const typedBridge = options.typedBridge ?? (0, godot_typed_api_js_1.createGlobalTypedBindingBridge)();
    const context = {
        typedBridge,
        CS: options.CS ?? createGodotCSNamespace(),
        now: options.now ?? (() => Date.now()),
        setTimeout: options.setTimeout ?? ((callback, ms) => {
            const timer = globalThis.setTimeout;
            if (typeof timer === "function")
                return timer(callback, ms);
            callback();
            return undefined;
        }),
        recordEvent: options.recordEvent,
    };
    (0, godot_runtime_context_js_1.setGodotRuntimeBridge)(typedBridge);
    return context;
}
function createGodotCSNamespace() {
    return { Input: new GodotInputFacade() };
}
function wrapGodotObject(value) {
    if (value instanceof GodotObjectRef) {
        return value;
    }
    return new GodotObjectRef(value);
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
    if (isNativeTypedGodotObject(value)) {
        return value;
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
function wrapBehaviourObject(value) {
    if (value instanceof GodotObjectRef)
        return value;
    if (isNativeTypedGodotObject(value))
        return new GodotObjectRef(value);
    throw new TypeError("JSB_OBJECT_DISPOSED: lifecycle payload must contain an engine-returned NativeTypedGodotObject.");
}
function isNativeTypedGodotObject(value) {
    if (!value || typeof value !== "object" || Array.isArray(value))
        return false;
    const candidate = value;
    if (typeof candidate.getInstanceId === "function" ||
        typeof candidate.getClass === "function" ||
        typeof candidate.free === "function" ||
        typeof candidate.call === "function") {
        return true;
    }
    const marker = value.__godotType;
    if (marker === "ObjectRef" || marker === "TypedObjectRef")
        return false;
    return false;
}
function toCamelCase(value) {
    return value.replace(/_([a-z0-9])/g, (_match, character) => character.toUpperCase());
}
function capitalize(value) {
    return value.length === 0 ? value : value[0].toUpperCase() + value.slice(1);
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
        object: source.object,
    };
}
