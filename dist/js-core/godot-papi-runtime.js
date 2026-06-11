import { ObjectRef, toGodotVariant, } from "./godot-api.js";
let nextValueRefId = 1;
let nextRuntimeHandleId = 1;
export class GodotPapiError extends Error {
    constructor(message, code = "godot_papi_error", causeValue) {
        super(message);
        this.code = code;
        this.causeValue = causeValue;
        this.name = "GodotPapiError";
    }
}
export class GodotPapiScope {
    constructor() {
        this.values = [null];
        this.closed = false;
    }
    add(value) {
        this.assertOpen();
        this.values.push(value);
        return this.values.length - 1;
    }
    get(index) {
        this.assertOpen();
        if (index < 0 || index >= this.values.length) {
            throw new GodotPapiError(`Scope value index is out of range: ${index}`, "scope_index_out_of_range");
        }
        return this.values[index];
    }
    close() {
        this.closed = true;
        this.values.splice(0, this.values.length);
    }
    get size() {
        return this.closed ? 0 : this.values.length;
    }
    assertOpen() {
        if (this.closed) {
            throw new GodotPapiError("Scope is already closed.", "scope_closed");
        }
    }
}
export class GodotPapiValueRef {
    constructor(id, value, released = false) {
        this.id = id;
        this.value = value;
        this.released = released;
    }
    get() {
        if (this.released) {
            throw new GodotPapiError(`ValueRef has been released: ${this.id}`, "value_ref_released");
        }
        return this.value;
    }
    release() {
        this.value = undefined;
        this.released = true;
    }
    get isReleased() {
        return this.released;
    }
}
export class GodotPapiObjectProxy {
    constructor(runtime, ref) {
        this.runtime = runtime;
        this.ref = ref;
    }
    get handle() {
        return this.ref.handle;
    }
    get className() {
        return this.ref.className;
    }
    toVariant() {
        return this.ref.toVariant();
    }
    setProperty(name, value) {
        return this.runtime.setProperty(this, name, value);
    }
    getProperty(name) {
        return this.runtime.getProperty(this, name);
    }
    callMethod(name, args = []) {
        return this.runtime.callMethod(this, name, args);
    }
    signal(name) {
        return new GodotPapiSignal(this.runtime, this, name);
    }
    release() {
        return this.runtime.releaseObject(this);
    }
    isValid() {
        return this.runtime.isObjectValid(this);
    }
}
export class GodotPapiSignal {
    constructor(runtime, target, signalName) {
        this.runtime = runtime;
        this.target = target;
        this.signalName = signalName;
    }
    connect(callback) {
        return this.runtime.connectSignal(this.target, this.signalName, callback);
    }
}
export class GodotPapiSignalConnection {
    constructor(connection) {
        this.connection = connection;
    }
    get callbackId() {
        return this.connection.callbackId;
    }
    get signalName() {
        return this.connection.signalName;
    }
    disconnect() {
        return this.connection.disconnect();
    }
}
export class GodotPapiObjectMapper {
    constructor(runtime) {
        this.runtime = runtime;
        this.handleToProxy = new Map();
    }
    wrap(value) {
        if (value instanceof GodotPapiObjectProxy) {
            return value;
        }
        const ref = value instanceof ObjectRef ? value : this.runtime.client.wrapObjectHandle(value);
        const existing = this.handleToProxy.get(ref.handle);
        if (existing) {
            return existing;
        }
        const proxy = new GodotPapiObjectProxy(this.runtime, ref);
        this.handleToProxy.set(ref.handle, proxy);
        return proxy;
    }
    async release(proxy) {
        await this.runtime.releaseObject(proxy);
    }
    forget(handle) {
        this.handleToProxy.delete(handle);
    }
    get size() {
        return this.handleToProxy.size;
    }
}
export class GodotPapiClassRegistry {
    constructor(runtime) {
        this.runtime = runtime;
        this.definitions = new Map();
    }
    define(definition) {
        if (!definition.className) {
            throw new GodotPapiError("Class definition requires className.", "class_name_required");
        }
        const normalized = normalizeClassDefinition(definition);
        this.definitions.set(normalized.className, normalized);
        return this.getFacade(normalized.className);
    }
    get(className) {
        return this.definitions.get(className);
    }
    has(className) {
        return this.definitions.has(className);
    }
    getFacade(className) {
        const definition = this.definitions.get(className);
        if (!definition) {
            throw new GodotPapiError(`Godot class is not registered: ${className}`, "class_not_registered");
        }
        return {
            className,
            definition,
            newInstance: (...args) => this.runtime.createObject(className, args),
            wrap: (handle) => this.runtime.wrapObject(handle),
        };
    }
    property(className, propertyName) {
        return findMember(this.collectClassChain(className), "properties", propertyName);
    }
    method(className, methodName) {
        return findMember(this.collectClassChain(className), "methods", methodName);
    }
    signal(className, signalName) {
        return findMember(this.collectClassChain(className), "signals", signalName);
    }
    listClassNames() {
        return [...this.definitions.keys()].sort();
    }
    collectClassChain(className) {
        const chain = [];
        let current = this.definitions.get(className);
        while (current) {
            chain.unshift(current);
            current = current.superClassName ? this.definitions.get(current.superClassName) : undefined;
        }
        return chain;
    }
}
export class GodotPapiRuntime {
    constructor(client) {
        this.client = client;
        this.scopes = [];
        this.valueRefs = new Map();
        this.objectMapper = new GodotPapiObjectMapper(this);
        this.classRegistry = new GodotPapiClassRegistry(this);
    }
    openScope() {
        const scope = new GodotPapiScope();
        this.scopes.push(scope);
        return scope;
    }
    closeScope(scope = this.currentScope()) {
        const active = this.scopes.pop();
        if (!active || active !== scope) {
            throw new GodotPapiError("Scope close order is invalid.", "scope_order_invalid");
        }
        active.close();
    }
    currentScope() {
        const scope = this.scopes[this.scopes.length - 1];
        if (!scope) {
            throw new GodotPapiError("No active scope.", "scope_missing");
        }
        return scope;
    }
    createValueRef(value) {
        const ref = new GodotPapiValueRef(nextValueRefId, value);
        nextValueRefId += 1;
        this.valueRefs.set(ref.id, ref);
        return ref;
    }
    getValueRef(id) {
        const ref = this.valueRefs.get(id);
        if (!ref) {
            throw new GodotPapiError(`ValueRef does not exist: ${id}`, "value_ref_not_found");
        }
        return ref.get();
    }
    releaseValueRef(id) {
        const ref = this.valueRefs.get(id);
        if (!ref) {
            return;
        }
        ref.release();
        this.valueRefs.delete(id);
    }
    defineClass(definition) {
        return this.classRegistry.define(definition);
    }
    getClass(className) {
        return this.classRegistry.getFacade(className);
    }
    async createObject(className, args = []) {
        const definition = this.classRegistry.get(className);
        if (!definition) {
            throw new GodotPapiError(`Godot class is not registered: ${className}`, "class_not_registered");
        }
        if (args.length > 0) {
            throw new GodotPapiError("Constructor arguments are not supported by the current Godot dispatcher.", "constructor_args_unsupported");
        }
        const handle = `papi_${nextRuntimeHandleId}_${className}`;
        nextRuntimeHandleId += 1;
        const objectHandle = await this.client.callApi("papi.class.create", {
            className,
            handle,
            args: args.map(arg => toGodotVariant(arg)),
        });
        return this.wrapObject(objectHandle);
    }
    async getNode(path, typeHint = "Node") {
        const handle = `papi_${nextRuntimeHandleId}_${typeHint}`;
        nextRuntimeHandleId += 1;
        const objectHandle = await this.client.callApi("papi.node.get", {
            path,
            handle,
            typeHint,
        });
        return this.wrapObject(objectHandle);
    }
    async loadResource(path, typeHint = "Resource") {
        const handle = `papi_${nextRuntimeHandleId}_${typeHint}`;
        nextRuntimeHandleId += 1;
        const objectHandle = await this.client.callApi("papi.resource.load", {
            path,
            typeHint,
            handle,
        });
        return this.wrapObject(objectHandle);
    }
    async instantiateScene(path) {
        const handle = `papi_${nextRuntimeHandleId}_Node`;
        nextRuntimeHandleId += 1;
        const objectHandle = await this.client.callApi("papi.scene.instantiate", {
            path,
            handle,
        });
        return this.wrapObject(objectHandle);
    }
    async changeSceneToFile(path) {
        await this.client.callApi("papi.scene.change_to_file", { path });
    }
    async reloadCurrentScene() {
        await this.client.callApi("papi.scene.reload_current", {});
    }
    async getSingleton(name, typeHint = name) {
        const handle = `papi_${nextRuntimeHandleId}_${typeHint}`;
        nextRuntimeHandleId += 1;
        const objectHandle = await this.client.callApi("papi.singleton.get", {
            name,
            typeHint,
            handle,
        });
        return this.wrapObject(objectHandle);
    }
    wrapObject(value) {
        return this.objectMapper.wrap(value);
    }
    async setProperty(proxy, propertyName, value) {
        const property = this.classRegistry.property(proxy.className, propertyName);
        if (property?.readOnly) {
            throw new GodotPapiError(`Property is readonly: ${proxy.className}.${propertyName}`, "property_readonly");
        }
        await this.client.callApi("papi.object.set", {
            target: proxy.handle,
            property: property?.godotName ?? propertyName,
            value,
        });
    }
    async getProperty(proxy, propertyName) {
        const property = this.classRegistry.property(proxy.className, propertyName);
        const value = await this.client.callApi("papi.object.get", {
            target: proxy.handle,
            property: property?.godotName ?? propertyName,
        });
        return this.normalizeReturnValue(value);
    }
    async callMethod(proxy, methodName, args = []) {
        const method = this.classRegistry.method(proxy.className, methodName);
        const value = await this.client.callApi("papi.object.call", {
            target: proxy.handle,
            method: method?.godotName ?? methodName,
            args,
        });
        return this.normalizeReturnValue(value);
    }
    async connectSignal(proxy, signalName, callback) {
        const signal = this.classRegistry.signal(proxy.className, signalName);
        const connection = await this.client.connectSignalRefWithOperation(proxy.ref, signal?.godotName ?? signalName, event => {
            callback(this.normalizeSignalEvent(event));
        }, "papi.signal.connect", "papi.signal.disconnect");
        return new GodotPapiSignalConnection(connection);
    }
    async releaseObject(proxy) {
        this.objectMapper.forget(proxy.handle);
        await this.client.callApi("papi.object.release", {
            target: proxy.handle,
        });
    }
    async isObjectValid(proxy) {
        return this.client.callApi("papi.object.is_valid", {
            target: proxy.handle,
        });
    }
    async capture(operation) {
        try {
            const value = await operation();
            this.lastException = undefined;
            return value;
        }
        catch (error) {
            this.lastException = error;
            throw error;
        }
    }
    getLastException() {
        return this.lastException;
    }
    snapshot() {
        return {
            scopeDepth: this.scopes.length,
            retainedValueRefs: this.valueRefs.size,
            mappedObjects: this.objectMapper.size,
            registeredClasses: this.classRegistry.listClassNames(),
            lastException: this.lastException instanceof Error ? this.lastException.message : undefined,
        };
    }
    normalizeReturnValue(value) {
        if (isGodotObjectHandle(value)) {
            return this.wrapObject(value);
        }
        if (Array.isArray(value)) {
            return value.map(item => this.normalizeReturnValue(item));
        }
        if (value && typeof value === "object" && !("__godotType" in value)) {
            const result = {};
            for (const [key, item] of Object.entries(value)) {
                result[key] = this.normalizeReturnValue(item);
            }
            return result;
        }
        return value;
    }
    normalizeSignalEvent(event) {
        return {
            callbackId: event.callbackId,
            signalName: event.signalName,
            args: event.args.map(arg => this.normalizeReturnValue(arg)),
        };
    }
}
export function createGodotPapiRuntime(client) {
    return new GodotPapiRuntime(client);
}
export function isGodotObjectHandle(value) {
    return Boolean(value &&
        typeof value === "object" &&
        value.__godotType === "ObjectRef" &&
        typeof value.handle === "string");
}
function normalizeClassDefinition(definition) {
    return {
        ...definition,
        kind: definition.kind ?? "object",
        properties: (definition.properties ?? []).map(property => ({
            ...property,
            godotName: property.godotName ?? property.name,
        })),
        methods: (definition.methods ?? []).map(method => ({
            ...method,
            godotName: method.godotName ?? method.name,
        })),
        signals: (definition.signals ?? []).map(signal => ({
            ...signal,
            godotName: signal.godotName ?? signal.name,
        })),
    };
}
function findMember(chain, key, name) {
    for (let index = chain.length - 1; index >= 0; index -= 1) {
        const members = (chain[index][key] ?? []);
        const found = members.find(member => member.name === name || member.godotName === name);
        if (found) {
            return found;
        }
    }
    return undefined;
}
export function toGodotPapiVariant(value) {
    return toGodotVariant(value);
}
