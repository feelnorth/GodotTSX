export class GodotObjectRef {
    constructor(bridge, handle, className = "Object") {
        this.bridge = bridge;
        this.handle = handle;
        this.className = className;
    }
    async set(property, value) {
        await this.bridge.call("papi.object.set", {
            target: this.handle,
            property,
            value: toGodotVariant(value),
        });
    }
    async get(property) {
        return this.bridge.call("papi.object.get", {
            target: this.handle,
            property,
        });
    }
    async call(method, args = []) {
        return this.bridge.call("papi.object.call", {
            target: this.handle,
            method,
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
export class GodotBehaviour {
    constructor(node, context) {
        this.node = node;
        this.context = context;
    }
}
export class GodotBehaviourRegistry {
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
export class GodotJsBehaviourHost {
    constructor(factories, bridge, context) {
        this.factories = factories;
        this.bridge = bridge;
        this.instances = new Map();
        this.runtimeContext = context ?? createDefaultGodotBehaviourContext(bridge);
    }
    get context() {
        return this.runtimeContext;
    }
    async dispatchEvent(event) {
        this.applyInputEvent(event);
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
    applyInputEvent(event) {
        const payload = event.payload ?? {};
        if (event.type === "wechat.touch_start" || event.type === "wechat.touch_move") {
            const touches = Array.isArray(payload.touches) ? payload.touches : [];
            this.runtimeContext.input.touchCount = Math.max(1, touches.length);
            this.runtimeContext.input.mouseDown = event.type === "wechat.touch_start";
            this.runtimeContext.input.mouseUp = false;
            return;
        }
        if (event.type === "wechat.touch_end" || event.type === "wechat.touch_cancel") {
            this.runtimeContext.input.touchCount = 0;
            this.runtimeContext.input.mouseDown = false;
            this.runtimeContext.input.mouseUp = true;
        }
    }
}
export function createDefaultGodotBehaviourContext(bridge) {
    return {
        bridge,
        input: {
            mouseDown: false,
            mouseUp: false,
            touchCount: 0,
        },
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
export function createGodotBehaviourContext(bridge, options = {}) {
    const defaults = createDefaultGodotBehaviourContext(bridge);
    return {
        bridge,
        input: {
            ...defaults.input,
            ...options.input,
        },
        now: options.now ?? defaults.now,
        setTimeout: options.setTimeout ?? defaults.setTimeout,
        recordEvent: options.recordEvent,
    };
}
export function wrapGodotObject(bridge, value) {
    if (value instanceof GodotObjectRef) {
        return value;
    }
    return new GodotObjectRef(bridge, value.handle, value.className ?? "Object");
}
export function vector3(x, y, z) {
    return { __godotType: "Vector3", x, y, z };
}
export function toGodotVariant(value) {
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
