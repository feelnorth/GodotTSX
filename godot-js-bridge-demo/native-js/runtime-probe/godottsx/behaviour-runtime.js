"use strict";
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.GodotTsInspectorPlugin = exports.GodotTsEditorPlugin = exports.hotpath = exports.GodotJsBehaviourHost = exports.GodotBehaviourRegistry = exports.GodotBehaviour = exports.NOTIFICATION_PREDELETE = exports.GodotObjectRef = exports.GodotInputFacade = void 0;
exports.dispatchTypedLifecycle = dispatchTypedLifecycle;
exports.createDefaultGodotBehaviourContext = createDefaultGodotBehaviourContext;
exports.createGodotBehaviourContext = createGodotBehaviourContext;
exports.createGodotCSNamespace = createGodotCSNamespace;
exports.wrapGodotObject = wrapGodotObject;
exports.vector3 = vector3;
exports.toGodotVariant = toGodotVariant;
exports.getGdClassMetadata = getGdClassMetadata;
exports.gdclass = gdclass;
exports.gdtool = gdtool;
exports.fast = fast;
exports.assertFast = assertFast;
exports.gdexport = gdexport;
exports.gdsignal = gdsignal;
exports.gdnode = gdnode;
exports.gdcomp = gdcomp;
exports.asScript = asScript;
exports.registerEditorPlugin = registerEditorPlugin;
exports.getRegisteredEditorPlugins = getRegisteredEditorPlugins;
const godot_typed_api_js_1 = require("./godot-typed-api.js");
const godot_runtime_context_js_1 = require("./godot-runtime-context.js");
const godot_typed_generated_js_1 = require("./generated/godot.typed.generated.js");
const godot_typed_ids_js_1 = require("./generated/godot.typed.ids.js");
// BEGIN GENERATED GDCLASS HOOKS
const gdclassHooks = {
    start: ["_ready"],
    update: ["_process"],
    physics_update: ["_physics_process"],
    input: ["_input"],
    exit_tree: ["_exit_tree"],
    notification: ["_notification"],
};
const gdclassEvents = {
    property_changed: "OnPropertyChanged",
    reload: "OnReload",
};
const RESOLVED_ZERO = Promise.resolve(0);
const RESOLVED_TRUE = Promise.resolve(true);
const RESOLVED_FALSE = Promise.resolve(false);
const InputSingleton = godot_typed_generated_js_1.Input;
const stockIsMouseButtonPressed = InputSingleton.isMouseButtonPressed;
const INPUT_CLASS_ID = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.Input;
const INPUT_IS_MOUSE_BUTTON_PRESSED_METHOD_ID = godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["Input.is_mouse_button_pressed"];
const globalInputScope = globalThis;
const origPromiseProto = Promise.prototype;
const origPromiseThen = origPromiseProto.then;
const kTrustedNativeRef = Symbol();
const EMPTY_EXPECTED_NAMESPACE = {};
const initTypedNs = globalInputScope.__godottsxTypedGodot;
const initFastHost = globalInputScope.__godottsxFastSingletonHost;
const hasInitFastInput = Boolean(initTypedNs) &&
    typeof initTypedNs === "object" &&
    typeof initTypedNs.callSingletonTypedMethod === "function" &&
    Boolean(initFastHost) &&
    typeof initFastHost === "object" &&
    typeof initFastHost.boolInt1 === "function";
let boundFastHost = hasInitFastInput ? initFastHost : undefined;
let boundExpectedNamespace = hasInitFastInput ? initTypedNs : EMPTY_EXPECTED_NAMESPACE;
let boundExpectedStockSingleton = hasInitFastInput ? initTypedNs.callSingletonTypedMethod : undefined;
class GodotInputFacade {
    constructor() {
        this.downMask = 0;
        this.upMask = 0;
    }
    /** @internal */
    bindFastHost() {
        const ns = globalInputScope.__godottsxTypedGodot;
        const fh = globalInputScope.__godottsxFastSingletonHost;
        if (ns &&
            typeof ns === "object" &&
            typeof ns.callSingletonTypedMethod === "function" &&
            fh &&
            typeof fh === "object" &&
            typeof fh.boolInt1 === "function") {
            if (boundExpectedNamespace !== ns)
                boundExpectedNamespace = ns;
            if (boundExpectedStockSingleton !== ns.callSingletonTypedMethod) {
                boundExpectedStockSingleton = ns.callSingletonTypedMethod;
            }
            if (boundFastHost !== fh)
                boundFastHost = fh;
        }
    }
    sampleButtonPressed(button) {
        if (InputSingleton.isMouseButtonPressed === stockIsMouseButtonPressed) {
            if ((button | 0) === button) {
                if (typeof __godottsxTypedGodot === "object" &&
                    __godottsxTypedGodot === boundExpectedNamespace &&
                    boundExpectedNamespace.callSingletonTypedMethod === boundExpectedStockSingleton) {
                    if (boundFastHost !== undefined) {
                        const fastRes = boundFastHost.boolInt1(INPUT_CLASS_ID, INPUT_IS_MOUSE_BUTTON_PRESSED_METHOD_ID, button);
                        if (fastRes >= 0) {
                            return fastRes === 1;
                        }
                    }
                }
                else if (typeof godot_typed_api_js_1.tryFastSingletonBoolInt1 === "function") {
                    const fastRes = (0, godot_typed_api_js_1.tryFastSingletonBoolInt1)(INPUT_CLASS_ID, INPUT_IS_MOUSE_BUTTON_PRESSED_METHOD_ID, button);
                    if (fastRes >= 0) {
                        return fastRes === 1;
                    }
                }
            }
            return stockIsMouseButtonPressed(button);
        }
        return InputSingleton.isMouseButtonPressed(button);
    }
    isMouseButtonDownSync(button) {
        const pressed = this.sampleButtonPressed(button);
        if ((button | 0) === button && button >= 0 && button <= 30) {
            const bit = 1 << button;
            const previous = (this.downMask & bit) !== 0;
            if (pressed !== previous) {
                this.downMask ^= bit;
                return pressed;
            }
            return false;
        }
        const map = this.downOverflow ?? (this.downOverflow = new Map());
        const previous = map.get(button) ?? false;
        map.set(button, pressed);
        return pressed && !previous;
    }
    isMouseButtonUpSync(button) {
        const pressed = this.sampleButtonPressed(button);
        if ((button | 0) === button && button >= 0 && button <= 30) {
            const bit = 1 << button;
            const previous = (this.upMask & bit) !== 0;
            if (pressed !== previous) {
                this.upMask ^= bit;
                return !pressed;
            }
            return false;
        }
        const map = this.upOverflow ?? (this.upOverflow = new Map());
        const previous = map.get(button) ?? false;
        map.set(button, pressed);
        return !pressed && previous;
    }
    isMouseButtonSync(button) {
        return this.sampleButtonPressed(button);
    }
    getTouchCountSync() {
        return 0;
    }
    GetMouseButtonDown(button) {
        return this.isMouseButtonDownSync(button) ? RESOLVED_TRUE : RESOLVED_FALSE;
    }
    GetMouseButtonUp(button) {
        return this.isMouseButtonUpSync(button) ? RESOLVED_TRUE : RESOLVED_FALSE;
    }
    GetMouseButton(button) {
        return this.isMouseButtonSync(button) ? RESOLVED_TRUE : RESOLVED_FALSE;
    }
    getTouchCount() {
        return RESOLVED_ZERO;
    }
}
exports.GodotInputFacade = GodotInputFacade;
class GodotObjectRef {
    constructor(nativeObject, trusted = undefined) {
        this.nativeObject = nativeObject;
        if (trusted !== kTrustedNativeRef && !isNativeTypedGodotObject(nativeObject)) {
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
let objectRefWarmed = false;
function warmObjectRefOnce() {
    if (objectRefWarmed)
        return;
    objectRefWarmed = true;
    const a = {};
    const b = { _w: 1 };
    for (let i = 0; i < 450; i += 1) {
        const ref = new GodotObjectRef((i & 1) === 0 ? a : b, kTrustedNativeRef);
        ref.toVariant();
    }
}
if (hasInitFastInput) {
    warmObjectRefOnce();
}
exports.NOTIFICATION_PREDELETE = 1;
const cleanupHook = Symbol.for("godottsx.behaviour.cleanup");
const behaviourCleanups = new WeakMap();
const timerConfigToHost = new WeakMap();
let latestActiveBehaviourHost;
function unwrapRawGodotNode(candidate) {
    if (!candidate || typeof candidate !== "object")
        return null;
    if (candidate instanceof GodotBehaviour) {
        const inner = candidate.node?.nativeObject ?? candidate.node;
        return unwrapRawGodotNode(inner);
    }
    const rec = candidate;
    if ("nativeObject" in rec && rec.nativeObject && typeof rec.nativeObject === "object") {
        return rec.nativeObject;
    }
    if (typeof rec.getDirectNativeObject === "function") {
        const direct = rec.getDirectNativeObject();
        if (direct && typeof direct === "object")
            return direct;
    }
    return rec;
}
function getRawNodeInstanceIdString(candidate) {
    let cur = candidate;
    let fallback = "";
    for (let depth = 0; depth < 4 && cur && typeof cur === "object"; depth += 1) {
        if (cur instanceof GodotBehaviour) {
            const next = cur.owner ?? cur.node;
            if (next === cur)
                break;
            cur = next;
            continue;
        }
        const rec = cur;
        if (typeof rec.getInstanceId === "function") {
            try {
                const id = rec.getInstanceId();
                if (typeof id === "number" || typeof id === "bigint")
                    return String(id);
                if (typeof id === "string" && id.length > 0)
                    return id;
            }
            catch {
                // ignore invalid/freed object
            }
        }
        if (!fallback) {
            for (const k of ["typedObjectHandle", "objectHandle", "handle"]) {
                const v = rec[k];
                if (typeof v === "number" || typeof v === "bigint" || (typeof v === "string" && v.length > 0)) {
                    fallback = String(v);
                    break;
                }
            }
        }
        if ("nativeObject" in rec && rec.nativeObject && typeof rec.nativeObject === "object") {
            cur = rec.nativeObject;
            continue;
        }
        if (typeof rec.getDirectNativeObject === "function") {
            const direct = rec.getDirectNativeObject();
            if (direct && typeof direct === "object" && direct !== cur) {
                cur = direct;
                continue;
            }
        }
        break;
    }
    return fallback;
}
function resolveOwningBehaviourHost(context) {
    const cfg = context?._jsbCfg;
    if (cfg && typeof cfg === "object") {
        const bound = timerConfigToHost.get(cfg);
        if (bound)
            return bound;
    }
    return latestActiveBehaviourHost;
}
const customSignalRegistry = new Map();
function registerCustomSignalListener(objectId, signalName, callback) {
    let bySignal = customSignalRegistry.get(objectId);
    if (!bySignal) {
        bySignal = new Map();
        customSignalRegistry.set(objectId, bySignal);
    }
    let listeners = bySignal.get(signalName);
    if (!listeners) {
        listeners = new Set();
        bySignal.set(signalName, listeners);
    }
    listeners.add(callback);
    let removed = false;
    return () => {
        if (removed)
            return;
        removed = true;
        const map = customSignalRegistry.get(objectId);
        const set = map?.get(signalName);
        if (set) {
            set.delete(callback);
            if (set.size === 0)
                map.delete(signalName);
            if (map.size === 0)
                customSignalRegistry.delete(objectId);
        }
    };
}
function dispatchCustomSignalListeners(objectId, signalName, args) {
    const listeners = customSignalRegistry.get(objectId)?.get(signalName);
    if (!listeners || listeners.size === 0)
        return;
    for (const cb of [...listeners]) {
        cb(...args);
    }
}
function registerBehaviourCleanup(instance, cleanup) {
    let set = behaviourCleanups.get(instance);
    if (!set) {
        set = new Set();
        behaviourCleanups.set(instance, set);
        const timers = instance.context;
        const slotIdx = timers?._jsbSlot;
        const slotFlags = timers?._jsbCfg?.slotFlags;
        if (slotFlags !== undefined && typeof slotIdx === "number" && slotIdx >= 0 && slotIdx < slotFlags.length) {
            slotFlags[slotIdx] &= ~8;
        }
        Object.defineProperty(instance, cleanupHook, {
            configurable: true,
            value: () => runBehaviourCleanups(instance),
        });
    }
    set.add(cleanup);
}
function runBehaviourCleanups(instance) {
    const set = behaviourCleanups.get(instance);
    if (!set)
        return;
    behaviourCleanups.delete(instance);
    for (const fn of set) {
        try {
            fn();
        }
        catch {
            // ignore cleanup errors on already-freed targets
        }
    }
}
const activeDirectSignalCallbacks = new WeakMap();
function acquireDirectSignalListener(targetObj, signalName, callback, alreadyConnectedExternally) {
    if (!alreadyConnectedExternally && typeof callback === "function") {
        let bySig = activeDirectSignalCallbacks.get(targetObj);
        if (!bySig) {
            bySig = new Map();
            activeDirectSignalCallbacks.set(targetObj, bySig);
        }
        let cbs = bySig.get(signalName);
        if (!cbs) {
            cbs = new Set();
            bySig.set(signalName, cbs);
        }
        if (!cbs.has(callback)) {
            cbs.add(callback);
            const trackedBySig = bySig;
            const trackedCbs = cbs;
            return {
                listener: callback,
                release: () => {
                    trackedCbs.delete(callback);
                    if (trackedCbs.size === 0) {
                        trackedBySig.delete(signalName);
                    }
                },
            };
        }
    }
    return {
        listener: (...args) => callback(...args),
        release: null,
    };
}
class GodotBehaviour {
    constructor(node, context) {
        this.node = node;
        this.context = context;
        if (node instanceof GodotObjectRef) {
            this._jsbDirectSource = node;
            this._jsbDirectNode = node.nativeObject;
        }
        else {
            const holder = node;
            if (holder && typeof holder.getDirectNativeObject === "function") {
                this._jsbDirectSource = node;
                this._jsbDirectNode = node;
            }
            else if (holder && holder.nativeObject !== undefined) {
                this._jsbDirectSource = node;
                this._jsbDirectNode = holder.nativeObject;
            }
            else {
                this._jsbDirectSource = node;
                this._jsbDirectNode = node;
            }
        }
    }
    /**
     * 当前脚本挂载的 Godot 原生节点对象（可通过 `extends GodotBehaviour<Node3D>` 直接获得原生类强类型）。
     */
    get owner() {
        return this.getNativeNode();
    }
    getNativeNode() {
        if (this._jsbDirectNode !== undefined && this.node === this._jsbDirectSource) {
            return this._jsbDirectNode;
        }
        if (this.node instanceof GodotObjectRef) {
            return this.node.nativeObject;
        }
        const holder = this.node;
        if (holder && typeof holder.getDirectNativeObject === "function") {
            return this.node;
        }
        return (holder && holder.nativeObject !== undefined ? holder.nativeObject : this.node);
    }
    /**
     * 按相对或绝对节点路径查找子节点（对标 GDScript `$Path` / `get_node_or_null`，支持工程 `.tscn` 路径引号提示）。
     */
    $(nodePath) {
        const native = this.getNativeNode();
        if (native && typeof native.getNodeOrNull === "function") {
            const found = native.getNodeOrNull(String(nodePath));
            return (found ?? null);
        }
        return null;
    }
    /** 获取指定 Godot 节点上与脚本类匹配的存活实例。 */
    getScriptInstance(node, scriptClass) {
        if (node instanceof scriptClass)
            return node;
        return resolveOwningBehaviourHost(this.context)?.resolveComponentForTarget(node, scriptClass) ?? null;
    }
    /**
     * 跟随当前节点生命周期的异步等待（单位：秒）。若节点在等待期间被销毁，后续逻辑自动中止不触发。
     */
    wait(seconds) {
        const ms = Math.max(0, Number(seconds) || 0) * 1000;
        return new Promise((resolve) => {
            if (this.context && typeof this.context.setTimeout === "function") {
                this.context.setTimeout(resolve, ms);
            }
            else {
                resolve();
            }
        });
    }
    /** 节点释放时自动断开所连接的信号。 */
    listenSignal(target, signalName, callback) {
        const rawTarget = (target && typeof target === "object" && "nativeObject" in target
            ? target.nativeObject
            : target);
        if (rawTarget && typeof rawTarget.connect === "function") {
            let alreadyConnected = false;
            if (typeof rawTarget.isConnected === "function") {
                try {
                    alreadyConnected = Boolean(rawTarget.isConnected(signalName, callback));
                }
                catch {
                    alreadyConnected = false;
                }
            }
            const { listener, release } = acquireDirectSignalListener(rawTarget, signalName, callback, alreadyConnected);
            let connectResult;
            try {
                connectResult = rawTarget.connect(signalName, listener);
            }
            catch (err) {
                if (release)
                    release();
                throw err;
            }
            if (typeof connectResult === "number" && connectResult !== 0 && release) {
                release();
            }
            let disconnected = false;
            const off = () => {
                if (disconnected)
                    return;
                disconnected = true;
                if (release)
                    release();
                if (typeof rawTarget.disconnect === "function") {
                    try {
                        rawTarget.disconnect(signalName, listener);
                    }
                    catch {
                        // target may already be freed
                    }
                }
            };
            registerBehaviourCleanup(this, off);
            return off;
        }
        const wrapped = (...args) => callback(...args);
        // Web / 小游戏 Typed ABI v2：优先走强类型生成的 connect<PascalSignal>() 方法（如 connectTimeout / connectBodyEntered）
        if (target && typeof target === "object") {
            const pascal = String(signalName).replace(/(^|_)([a-z0-9])/g, (_, __, ch) => ch.toUpperCase());
            const typedTarget = target;
            const typedConnect = typedTarget[`connect${pascal}`];
            if (typeof typedConnect === "function") {
                typedConnect.call(target, wrapped);
                let disconnected = false;
                const off = () => {
                    if (disconnected)
                        return;
                    disconnected = true;
                    const typedDisconnect = typedTarget[`disconnect${pascal}`];
                    if (typeof typedDisconnect === "function") {
                        try {
                            typedDisconnect.call(target, wrapped);
                        }
                        catch {
                            // target may already be freed
                        }
                    }
                };
                registerBehaviourCleanup(this, off);
                return off;
            }
        }
        // 自定义 @gdsignal 跨脚本信号回退总线（面向未暴露通用 connect(str, cb) 的 Typed ABI v2 后端）
        const idKey = getRawNodeInstanceIdString(target);
        if (!idKey) {
            return () => { };
        }
        const off = registerCustomSignalListener(idKey, signalName, wrapped);
        registerBehaviourCleanup(this, off);
        return off;
    }
    emitSignal(signalName, ...args) {
        const idKey = getRawNodeInstanceIdString(this);
        const target = this.node;
        if (target && typeof target.emitSignal === "function") {
            target.emitSignal(signalName, ...args);
        }
        else if (target && target.nativeObject && typeof target.nativeObject.emitSignal === "function") {
            target.nativeObject.emitSignal(signalName, ...args);
        }
        else if (target && target.nativeObject && typeof target.nativeObject.call === "function") {
            target.nativeObject.call("emit_signal", signalName, ...args);
        }
        else if (target && typeof target.call === "function") {
            void target.call("emit_signal", [signalName, ...args]);
        }
        if (idKey) {
            dispatchCustomSignalListeners(idKey, signalName, args);
        }
    }
}
exports.GodotBehaviour = GodotBehaviour;
function unwrapShadowedGdNodeFields(inst, nodeKeys) {
    if (!inst || typeof inst !== "object" || nodeKeys.length === 0)
        return;
    const rec = inst;
    for (let i = 0; i < nodeKeys.length; i += 1) {
        const key = nodeKeys[i];
        if (Object.prototype.hasOwnProperty.call(rec, key) && (rec[key] === undefined || rec[key] === null)) {
            delete rec[key];
        }
    }
}
class GodotBehaviourRegistry {
    constructor() {
        this.registeredFactories = {};
    }
    register(name, BehaviourClass) {
        const nodeKeys = Object.keys(getGdClassMetadata(BehaviourClass)?.nodes ?? {});
        const factory = nodeKeys.length === 0
            ? (node, context) => new BehaviourClass(node, context)
            : (node, context) => {
                const created = new BehaviourClass(node, context);
                unwrapShadowedGdNodeFields(created, nodeKeys);
                return created;
            };
        this.registeredFactories[name] = Object.defineProperty(factory, "_jsbProto", {
            value: BehaviourClass.prototype,
            configurable: true,
        });
        return this;
    }
    get factories() {
        return { ...this.registeredFactories };
    }
}
exports.GodotBehaviourRegistry = GodotBehaviourRegistry;
const NO_FAST_SLOT = -1;
const fastFactoryRunners = new WeakMap();
function createFastFactoryRunner(factory) {
    let cachedProto = null;
    let cachedProtoKind = 0;
    let cachedStartFn = undefined;
    return (mb, timers, flags, ctrl, slotIdx, onHooklessProto) => {
        const inst = factory(mb, timers);
        const hasFastSlot = slotIdx >= 0 &&
            flags !== undefined &&
            slotIdx < flags.length &&
            (ctrl === undefined || ctrl[0] === 0);
        const rec = {
            instance: inst,
            timers,
            started: false,
            destroying: false,
            slotIdx: hasFastSlot ? slotIdx : undefined,
            hooklessReady: false,
            _jsbUpdClean: 0,
            _jsbPhysClean: 0,
            _jsbExitClean: 0,
            _jsbDestroyClean: 0,
        };
        if (!hasFastSlot) {
            return rec;
        }
        const proto = getLifecyclePrototype(inst);
        if (proto !== null && proto === cachedProto) {
            if (cachedProtoKind === 2 &&
                inst[gdclassHooks.start[0]] === cachedStartFn) {
                return rec;
            }
            if (cachedProtoKind === 1 &&
                inst[gdclassHooks.start[0]] === undefined &&
                (inst[gdclassHooks.update[0]] === undefined || typeof inst[gdclassHooks.update[0]] !== "function") &&
                typeof inst[gdclassHooks.physics_update[0]] !== "function" && typeof inst[gdclassHooks.input[0]] !== "function") {
                rec.hooklessReady = true;
                const noExit = (!(gdclassHooks.exit_tree[0] in inst) || !hasLifecycleOwnProperty(inst, gdclassHooks.exit_tree[0])) &&
                    true;
                const noDestroy = !(cleanupHook in inst) || !hasLifecycleOwnProperty(inst, cleanupHook);
                if (noExit || noDestroy) {
                    flags[slotIdx] = (flags[slotIdx] & 67) | (noExit ? 4 : 0) | (noDestroy ? 8 : 0);
                }
                return rec;
            }
        }
        if (inst[gdclassHooks.start[0]] === undefined) {
            rec.hooklessReady = true;
            if ((inst[gdclassHooks.update[0]] === undefined || typeof inst[gdclassHooks.update[0]] !== "function") &&
                typeof inst[gdclassHooks.physics_update[0]] !== "function" && typeof inst[gdclassHooks.input[0]] !== "function" && onHooklessProto !== undefined &&
                onHooklessProto(proto)) {
                cachedProto = proto;
                cachedProtoKind = 1;
                const noExit = (!(gdclassHooks.exit_tree[0] in inst) || !hasLifecycleOwnProperty(inst, gdclassHooks.exit_tree[0])) &&
                    true;
                const noDestroy = !(cleanupHook in inst) || !hasLifecycleOwnProperty(inst, cleanupHook);
                if (noExit || noDestroy) {
                    flags[slotIdx] = (flags[slotIdx] & 67) | (noExit ? 4 : 0) | (noDestroy ? 8 : 0);
                }
            }
        }
        else if (proto !== null &&
            proto !== Object.prototype &&
            !hasLifecycleOwnProperty(inst, gdclassHooks.start[0]) &&
            true) {
            const ready = proto[gdclassHooks.start[0]];
            if (typeof ready === "function") {
                cachedProto = proto;
                cachedProtoKind = 2;
                cachedStartFn = ready;
            }
        }
        return rec;
    };
}
class BehaviourTimers {
    constructor(hostCfg, active, slotIdx = NO_FAST_SLOT) {
        const runtime = hostCfg.runtimeContext;
        this.typedBridge = runtime.typedBridge;
        this.CS = runtime.CS;
        this.now = runtime.now;
        this.recordEvent = runtime.recordEvent;
        this._jsbCfg = hostCfg;
        this._jsbAct = active;
        this._jsbPend = undefined;
        this._jsbSlot = slotIdx;
        this._jsbSetTm = undefined;
        if (!active && slotIdx >= 0) {
            const slotFlags = hostCfg.slotFlags;
            if (slotFlags !== undefined && slotIdx < slotFlags.length) {
                slotFlags[slotIdx] |= 2;
            }
        }
    }
    get setTimeout() {
        return this._jsbSetTm ?? (this._jsbSetTm = (callback, ms) => this.scheduleTimer(callback, ms));
    }
    scheduleTimer(callback, ms) {
        if (!this._jsbAct)
            return undefined;
        const cfg = this._jsbCfg;
        const flags = cfg.slotFlags;
        const idx = this._jsbSlot;
        if (flags !== undefined && idx >= 0 && idx < flags.length && (flags[idx] & 2) !== 0) {
            this._jsbAct = false;
            return undefined;
        }
        const pending = this._jsbPend ?? (this._jsbPend = new Set());
        const timer = { callback };
        pending.add(timer);
        if (flags !== undefined && idx >= 0 && idx < flags.length) {
            flags[idx] |= 1;
        }
        try {
            timer.handle = cfg.runtimeContext.setTimeout(() => {
                const execute = timer.callback;
                timer.callback = undefined;
                if (this._jsbPend === pending && pending.delete(timer)) {
                    const curFlags = cfg.slotFlags;
                    const curIdx = this._jsbSlot;
                    if (pending.size === 0 && curFlags !== undefined && curIdx >= 0 && curIdx < curFlags.length) {
                        curFlags[curIdx] &= ~1;
                    }
                    execute?.();
                }
            }, ms);
            return timer.handle;
        }
        catch (error) {
            timer.callback = undefined;
            pending.delete(timer);
            const curFlags = cfg.slotFlags;
            if (pending.size === 0 && curFlags !== undefined && idx >= 0 && idx < curFlags.length) {
                curFlags[idx] &= ~1;
            }
            throw error;
        }
    }
    suspend() {
        this._jsbAct = false;
        const cfg = this._jsbCfg;
        const flags = cfg.slotFlags;
        const idx = this._jsbSlot;
        if (flags !== undefined && idx >= 0 && idx < flags.length) {
            flags[idx] = (flags[idx] & ~1) | 2;
        }
        const pending = this._jsbPend;
        this._jsbPend = undefined;
        if (!pending)
            return;
        // 脱离旧回调后再调用调度器。即使调度器未提供取消，旧业务引用也已释放。
        for (const timer of pending)
            timer.callback = undefined;
        const clearFn = cfg.clearTimeout;
        if (clearFn) {
            for (const timer of pending) {
                if (timer.handle !== undefined)
                    clearFn(timer.handle);
            }
        }
    }
    resume() {
        this._jsbAct = true;
        const flags = this._jsbCfg.slotFlags;
        const idx = this._jsbSlot;
        if (flags !== undefined && idx >= 0 && idx < flags.length) {
            flags[idx] &= ~2;
        }
    }
}
function createHostBehaviourTimersCtor(hostCfg) {
    const runtime = hostCfg.runtimeContext;
    const proto = Object.create(BehaviourTimers.prototype);
    proto.typedBridge = runtime.typedBridge;
    proto.CS = runtime.CS;
    proto.now = runtime.now;
    proto.recordEvent = runtime.recordEvent;
    proto._jsbCfg = hostCfg;
    proto._jsbSetTm = undefined;
    const HostTimers = function (_cfg, active, slotIdx = NO_FAST_SLOT) {
        this._jsbAct = active;
        this._jsbPend = undefined;
        this._jsbSlot = slotIdx;
        if (!active && slotIdx >= 0) {
            const slotFlags = hostCfg.slotFlags;
            if (slotFlags !== undefined && slotIdx < slotFlags.length) {
                slotFlags[slotIdx] |= 2;
            }
        }
    };
    HostTimers.prototype = proto;
    return HostTimers;
}
function warmHostBehaviourTimers(TimersCtor, cfg, flags) {
    if (flags.length === 0)
        return;
    const saved = flags[0];
    const dummyPend = new Set([{ callback: undefined, handle: undefined }]);
    for (let i = 0; i < 450; i += 1) {
        const t = new TimersCtor(cfg, true, 0);
        if (i < 4) {
            t._jsbPend = dummyPend;
        }
        t.suspend();
    }
    flags[0] = saved;
}
function afterLifecycle(operation, finish) {
    return operation === undefined ? finish() : Promise.resolve(operation).then(finish);
}
class GodotJsBehaviourHost {
    constructor(factories, context = {}) {
        this.factories = factories;
        this.instances = new Map();
        this.hostTimersWarmed = false;
        this.slotFlags = undefined;
        this.slotCtrl = undefined;
        this.slotHandles = undefined;
        this.registerHooklessProto = undefined;
        this.slotRecords = new Array(256);
        this.fastFac0 = undefined;
        this.fastRun0 = undefined;
        this.fastFac1 = undefined;
        this.fastRun1 = undefined;
        this.fastFac2 = undefined;
        this.fastRun2 = undefined;
        this.fastFac3 = undefined;
        this.fastRun3 = undefined;
        this.nextFastFacSlot = 0;
        const normalizedContext = context && "call" in context && typeof context.call === "function" && !("typedBridge" in context)
            ? { typedBridge: context }
            : context;
        this.runtimeContext = createGodotBehaviourContext(normalizedContext);
        const inputCandidate = this.runtimeContext.CS?.Input;
        const fastInput = inputCandidate instanceof GodotInputFacade ? inputCandidate : undefined;
        if (fastInput !== undefined && normalizedContext.typedBridge === undefined) {
            fastInput.bindFastHost();
        }
        const globalTimers = globalThis;
        this.clearTimer = normalizedContext.clearTimeout ??
            (normalizedContext.setTimeout === undefined ? globalTimers.clearTimeout?.bind(globalTimers) : undefined);
        this.timerHostConfig = {
            runtimeContext: this.runtimeContext,
            clearTimeout: this.clearTimer,
            slotFlags: undefined,
            slotCtrl: undefined,
        };
        timerConfigToHost.set(this.timerHostConfig, this);
        latestActiveBehaviourHost = this;
        this.hostTimersCtor = createHostBehaviourTimersCtor(this.timerHostConfig);
        (0, godot_runtime_context_js_1.setGodotRuntimeBridge)(this.runtimeContext.typedBridge);
        if (new.target === GodotJsBehaviourHost &&
            typeof getLifecycleData(globalThis, "__godottsxNativeInvokeRegisteredLifecycle") === "function") {
            const instances = this.instances;
            Object.defineProperty(this, "__godottsxDispatchRegisteredLifecycleV1", {
                value: (handle, methodId, args) => this.dispatchRegisteredNativeLifecycle(instances, handle, methodId, args),
            });
            Object.defineProperty(this, "__godottsxFastHostMetaV1", {
                value: Object.freeze({
                    hostPrototype: GodotJsBehaviourHost.prototype,
                    instances,
                    stockTypedLifecycle,
                    stockNativeTypedLifecycle,
                    stockRegisterTypedInstance,
                    stockResumeTypedInstance,
                    stockUnregisterTypedInstance,
                    stockUnregisterNativeTypedInstance,
                    lifecycleFunctionPrototype,
                    stockLifecycleCall,
                    lifecycleMapPrototype,
                    stockLifecycleMapGet,
                    stockLifecycleMapHas,
                    stockLifecycleMapSet,
                    stockLifecycleMapDelete,
                    fastTimersV1: true,
                    objectRefCtor: GodotObjectRef,
                    timersCtor: this.hostTimersCtor,
                    timerHostConfig: this.timerHostConfig,
                    trustedNativeRef: kTrustedNativeRef,
                    bindSlotFlags: (flags, onProto, handles, ctrl) => {
                        this.slotFlags = flags;
                        this.slotCtrl = ctrl;
                        this.slotHandles = handles;
                        this.timerHostConfig.slotFlags = flags;
                        this.timerHostConfig.slotCtrl = ctrl;
                        this.registerHooklessProto = onProto;
                        if (!this.hostTimersWarmed) {
                            this.hostTimersWarmed = true;
                            warmHostBehaviourTimers(this.hostTimersCtor, this.timerHostConfig, flags);
                        }
                        return this.slotRecords;
                    },
                    updateSlotFlags: (flags) => {
                        this.slotFlags = flags;
                        this.timerHostConfig.slotFlags = flags;
                    },
                    registerVerified: (handle, className, nativeObject, slotIdx = NO_FAST_SLOT, knownFactory) => this.registerVerifiedNativeInstance(instances, handle, className, nativeObject, slotIdx, knownFactory),
                    dispatchVerified: (handle, methodId, delta, slotIdx = NO_FAST_SLOT) => this.dispatchVerifiedNativeLifecycle(instances, handle, methodId, delta, slotIdx),
                    unregisterVerified: (handle, slotIdx = NO_FAST_SLOT) => this.unregisterVerifiedNativeInstance(instances, handle, slotIdx),
                }),
            });
        }
    }
    get context() {
        return this.runtimeContext;
    }
    async dispatchEvent(event) {
        if (event.type === "godot.behaviour.start") {
            return this.startBehaviour(event.payload ?? {});
        }
        if (event.type === "godot.behaviour.update") {
            return this.updateBehaviour(event);
        }
        if (event.type === "godot.behaviour.destroy") {
            return this.unregisterNativeTypedInstance(String(event.payload?.handle ?? ""));
        }
        if (event.type === "godot.behaviour.property_changed") {
            const payload = event.payload ?? {};
            const handle = String(payload.handle ?? "");
            const name = typeof payload.name === "string" ? payload.name : "";
            if (!handle || !name)
                return { status: "ignored" };
            this.syncSlotsToInstances();
            const instance = this.instances.get(handle)?.instance;
            if (!instance)
                return { status: "missing_instance", handle };
            const decoded = decodeExportedPropertyValue(payload.value);
            instance[name] = decoded;
            const changed = instance[gdclassEvents.property_changed];
            if (typeof changed === "function")
                changed.call(instance, name, decoded);
            return { status: "property_updated", handle };
        }
        if (event.type === "godot.behaviour.call_method") {
            const payload = event.payload ?? {};
            const handle = String(payload.handle ?? "");
            const methodName = typeof payload.method === "string" ? payload.method : "";
            if (!handle || !methodName)
                return { status: "ignored" };
            this.syncSlotsToInstances();
            const instance = this.instances.get(handle)?.instance;
            if (!instance)
                return { status: "missing_instance", handle };
            const fn = instance[methodName];
            if (typeof fn !== "function")
                return { status: "missing_method", handle, method: methodName };
            const rawArgs = Array.isArray(payload.args) ? payload.args : [];
            const decodedArgs = rawArgs.map((item) => decodeExportedPropertyValue(item));
            const returnValue = fn.apply(instance, decodedArgs);
            return { status: "called", handle, method: methodName, value: returnValue ?? null };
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
    dispatchSignalDirect0(callbackId) {
        return (0, godot_typed_api_js_1.dispatchTypedSignalCallbackDirect0)(callbackId);
    }
    dispatchSignalDirect1(callbackId, arg0) {
        return (0, godot_typed_api_js_1.dispatchTypedSignalCallbackDirect1)(callbackId, arg0);
    }
    dispatchSignalDirect(callbackId, args) {
        return (0, godot_typed_api_js_1.dispatchTypedSignalCallbackDirect)(callbackId, args);
    }
    async dispatchTypedLifecycle(handle, methodId, args = [], metadata = {}) {
        return this.dispatchNativeTypedLifecycle(handle, methodId, args, metadata);
    }
    // 原生嵌套分发中，同步钩子可以在当前调用直接返回。
    dispatchNativeTypedLifecycle(handle, methodId, args = [], metadata = {}) {
        this.syncSlotsToInstances();
        const registered = this.instances.get(handle);
        if (methodId === 1 && !registered) {
            return this.startBehaviour(normalizeTypedLifecyclePayload(handle, metadata, args[0]));
        }
        return this.dispatchLifecycleToInstance(handle, methodId, args, registered);
    }
    dispatchRegisteredNativeLifecycle(instances, handle, methodId, args) {
        // Decline before calling an accessor or any application code. The full caller will then use its original payload.
        const prototype = GodotJsBehaviourHost.prototype;
        if (getLifecyclePrototype(this) !== prototype ||
            hasLifecycleOwnProperty(this, "dispatchTypedLifecycle") ||
            hasLifecycleOwnProperty(this, "dispatchNativeTypedLifecycle") ||
            getLifecycleData(prototype, "dispatchTypedLifecycle") !== stockTypedLifecycle ||
            getLifecycleData(prototype, "dispatchNativeTypedLifecycle") !== stockNativeTypedLifecycle ||
            getLifecyclePrototype(stockNativeTypedLifecycle) !== lifecycleFunctionPrototype ||
            hasLifecycleOwnProperty(stockNativeTypedLifecycle, "call") ||
            getLifecycleData(lifecycleFunctionPrototype, "call") !== stockLifecycleCall ||
            getLifecycleData(this, "instances") !== instances ||
            getLifecyclePrototype(instances) !== lifecycleMapPrototype ||
            hasLifecycleOwnProperty(instances, "get") ||
            getLifecycleData(lifecycleMapPrototype, "get") !== stockLifecycleMapGet)
            return undefined;
        this.syncSlotsToInstances();
        const registered = instances.get(handle);
        if (!registered)
            return undefined;
        return this.dispatchLifecycleToInstance(handle, methodId, args, registered);
    }
    isFastSlotEnabled() {
        return this.slotFlags !== undefined && (this.slotCtrl === undefined || this.slotCtrl[0] === 0);
    }
    disableFastSlots() {
        if (this.slotCtrl !== undefined) {
            this.slotCtrl[0] = 1;
        }
    }
    syncSlotsToInstances() {
        const flags = this.slotFlags;
        const ctrl = this.slotCtrl;
        const handles = this.slotHandles;
        const records = this.slotRecords;
        if (ctrl !== undefined && ctrl[3] !== 0) {
            const n = ctrl[3];
            ctrl[3] = 0;
            for (let i = 0; i < n; i += 1) {
                const s = ctrl[8 + i];
                const h = handles !== undefined ? handles[s] : undefined;
                const r = records[s];
                if (handles !== undefined)
                    handles[s] = undefined;
                records[s] = undefined;
                if (flags !== undefined && s < flags.length)
                    flags[s] = 2;
                if (h !== undefined && (r === undefined || r.inMap === true)) {
                    this.instances.delete(h);
                }
            }
        }
        if (handles === undefined)
            return;
        const bound = records.length < handles.length ? records.length : handles.length;
        for (let i = 0; i < bound; i += 1) {
            const rec = records[i];
            if (rec !== undefined && rec.inMap !== true && !rec.destroying) {
                const h = handles[i];
                if (typeof h === "string" && h.length > 0) {
                    rec.inMap = true;
                    this.instances.set(h, rec);
                }
            }
        }
    }
    resolveFastFactoryRunner(factory) {
        if (factory === this.fastFac0)
            return this.fastRun0;
        if (factory === this.fastFac1)
            return this.fastRun1;
        if (factory === this.fastFac2)
            return this.fastRun2;
        if (factory === this.fastFac3)
            return this.fastRun3;
        let runner = fastFactoryRunners.get(factory);
        if (runner === undefined) {
            runner = createFastFactoryRunner(factory);
            fastFactoryRunners.set(factory, runner);
        }
        const slot = this.nextFastFacSlot;
        this.nextFastFacSlot = (slot + 1) & 3;
        if (slot === 0) {
            this.fastFac0 = factory;
            this.fastRun0 = runner;
        }
        else if (slot === 1) {
            this.fastFac1 = factory;
            this.fastRun1 = runner;
        }
        else if (slot === 2) {
            this.fastFac2 = factory;
            this.fastRun2 = runner;
        }
        else {
            this.fastFac3 = factory;
            this.fastRun3 = runner;
        }
        return runner;
    }
    recordHooklessFlags(registered) {
        const flags = this.slotFlags;
        const idx = registered.slotIdx;
        if (flags === undefined ||
            idx === undefined ||
            idx < 0 ||
            idx >= flags.length ||
            !this.isFastSlotEnabled() ||
            registered.destroying) {
            return;
        }
        const inst = registered.instance;
        if (typeof inst[gdclassHooks.update[0]] !== "function" &&
            typeof inst[gdclassHooks.physics_update[0]] !== "function" && typeof inst[gdclassHooks.input[0]] !== "function" && this.registerHooklessProto !== undefined &&
            this.registerHooklessProto(Object.getPrototypeOf(inst))) {
            const noExit = !hasLifecycleOwnProperty(inst, gdclassHooks.exit_tree[0]);
            const noDestroy = !hasLifecycleOwnProperty(inst, cleanupHook);
            if (noExit || noDestroy) {
                flags[idx] = (flags[idx] & 67) | (noExit ? 4 : 0) | (noDestroy ? 8 : 0);
            }
        }
    }
    registerVerifiedNativeInstance(instances, handle, className, nativeObject, slotIdx = NO_FAST_SLOT, knownFactory) {
        if (!className || !handle) {
            return 4;
        }
        const flags = this.slotFlags;
        const validSlot = slotIdx >= 0 && flags !== undefined && slotIdx < flags.length;
        const useSlotOnly = validSlot &&
            this.isFastSlotEnabled() &&
            this.slotHandles !== undefined;
        if (!useSlotOnly) {
            this.syncSlotsToInstances();
        }
        if (instances.size !== 0 && instances.has(handle)) {
            return 3;
        }
        if (useSlotOnly) {
            const sh = this.slotHandles;
            const bound = this.slotRecords.length < sh.length ? this.slotRecords.length : sh.length;
            for (let i = 0; i < bound; i += 1) {
                if (sh[i] === handle && this.slotRecords[i] !== undefined && !this.slotRecords[i].destroying) {
                    return 3;
                }
            }
        }
        let factory = knownFactory;
        if (factory === undefined) {
            const candidate = this.factories[className];
            if (typeof candidate !== "function") {
                return 2;
            }
            factory = candidate;
        }
        const runner = factory === this.fastFac0
            ? this.fastRun0
            : factory === this.fastFac1
                ? this.fastRun1
                : this.resolveFastFactoryRunner(factory);
        const mb = new GodotObjectRef(nativeObject, kTrustedNativeRef);
        const timers = new this.hostTimersCtor(this.timerHostConfig, true, validSlot ? slotIdx : NO_FAST_SLOT);
        try {
            const rec = runner(mb, timers, flags, this.slotCtrl, validSlot ? slotIdx : NO_FAST_SLOT, this.registerHooklessProto);
            if (useSlotOnly) {
                rec.inMap = false;
                this.slotHandles[slotIdx] = handle;
                this.slotRecords[slotIdx] = rec;
                if (rec.hooklessReady === true) {
                    return 11;
                }
            }
            else {
                rec.inMap = true;
                instances.set(handle, rec);
                if (validSlot) {
                    this.slotRecords[slotIdx] = rec;
                    if (rec.hooklessReady === true) {
                        return 11;
                    }
                }
            }
        }
        catch (error) {
            timers.suspend();
            throw error;
        }
        return 1;
    }
    startVerifiedBehaviour(registered) {
        if (registered.started ||
            (registered.slotIdx !== undefined &&
                registered.slotIdx >= 0 &&
                this.slotFlags !== undefined &&
                registered.slotIdx < this.slotFlags.length &&
                (this.slotFlags[registered.slotIdx] & 64) !== 0)) {
            registered.started = true;
            return 6;
        }
        const instance = registered.instance;
        const ready = instance[gdclassHooks.start[0]];
        const readyOp = typeof ready === "function" ? ready.call(instance) : undefined;
        if (readyOp === undefined) {
            registered.started = true;
            this.recordHooklessFlags(registered);
            return 1;
        }
        const finishReady = () => {
            registered.started = true;
            this.recordHooklessFlags(registered);
            return 1;
        };
        if (typeof readyOp === "object" &&
            readyOp !== null &&
            getLifecyclePrototype(readyOp) === origPromiseProto &&
            readyOp.then === origPromiseThen) {
            return readyOp.then(finishReady);
        }
        return Promise.resolve(readyOp).then(finishReady);
    }
    dispatchVerifiedNativeLifecycle(instances, handle, methodId, delta, slotIdx = NO_FAST_SLOT) {
        let registered = slotIdx >= 0 && this.isFastSlotEnabled() && slotIdx < this.slotFlags.length
            ? this.slotRecords[slotIdx]
            : undefined;
        if (registered === undefined) {
            this.syncSlotsToInstances();
            registered = instances.get(handle);
        }
        if (methodId === 6) {
            if (!registered || registered.destroying)
                return 7;
            registered.timers.resume();
            return 5;
        }
        if (!registered)
            return undefined;
        if (methodId === 1)
            return this.startVerifiedBehaviour(registered);
        const instance = registered.instance;
        if (methodId === 2) {
            const update = instance[gdclassHooks.update[0]];
            if (typeof update !== "function")
                return 7;
            const op = update.call(instance, delta);
            return op === undefined ? 2 : op;
        }
        if (methodId === 3) {
            const physics = instance[gdclassHooks.physics_update[0]];
            if (typeof physics !== "function") {
                return 7;
            }
            const op = physics.call(instance, delta);
            return op === undefined ? 3 : op;
        }
        if (methodId === 5) {
            const timers = registered.timers;
            if (timers._jsbPend !== undefined) {
                timers.suspend();
            }
            else {
                timers._jsbAct = false;
                const tIdx = timers._jsbSlot;
                const tFlags = timers._jsbCfg.slotFlags;
                if (tFlags !== undefined && tIdx >= 0 && tIdx < tFlags.length) {
                    tFlags[tIdx] = (tFlags[tIdx] & ~1) | 2;
                }
            }
            const exit = instance[gdclassHooks.exit_tree[0]];
            const op = typeof exit === "function" ? exit.call(instance) : undefined;
            return op === undefined ? 4 : op;
        }
        return undefined;
    }
    unregisterVerifiedNativeInstance(instances, handle, slotIdx = NO_FAST_SLOT) {
        let registered = slotIdx >= 0 && this.isFastSlotEnabled() && slotIdx < this.slotFlags.length
            ? this.slotRecords[slotIdx]
            : undefined;
        if (registered === undefined) {
            this.syncSlotsToInstances();
            registered = instances.get(handle);
        }
        if (!registered || registered.destroying) {
            return 2;
        }
        registered.destroying = true;
        const rSlot = registered.slotIdx;
        if (rSlot !== undefined && rSlot >= 0) {
            this.slotRecords[rSlot] = undefined;
            if (this.slotHandles !== undefined) {
                this.slotHandles[rSlot] = undefined;
            }
            if (this.slotFlags !== undefined && rSlot < this.slotFlags.length) {
                this.slotFlags[rSlot] = 2;
            }
        }
        try {
            const timers = registered.timers;
            if (timers._jsbPend !== undefined) {
                timers.suspend();
            }
            else {
                timers._jsbAct = false;
            }
            const cleanup = registered.instance[cleanupHook]?.();
            if (cleanup === undefined) {
                if (registered.inMap !== false)
                    instances.delete(handle);
                return 1;
            }
            return Promise.resolve(cleanup).then(() => {
                if (registered.inMap !== false)
                    instances.delete(handle);
                return 1;
            }, error => {
                if (registered.inMap !== false)
                    instances.delete(handle);
                throw error;
            });
        }
        catch (error) {
            if (registered.inMap !== false)
                instances.delete(handle);
            throw error;
        }
    }
    dispatchLifecycleToInstance(handle, methodId, args, registered) {
        if (methodId === 1 && registered)
            return this.startRegisteredBehaviour(handle, registered);
        const instance = registered?.instance;
        if (methodId === 2) {
            const update = instance?.[gdclassHooks.update[0]];
            if (typeof update !== "function")
                return { status: "missing_instance", handle };
            return afterLifecycle(update.call(instance, Number(args[0] ?? 0)), () => ({ status: "updated", handle }));
        }
        if (methodId === 3) {
            const hook = instance?.[gdclassHooks.physics_update[0]];
            if (typeof hook !== "function") {
                return { status: "missing_instance", handle };
            }
            return afterLifecycle(hook.call(instance, Number(args[0] ?? 0)), () => ({ status: "physics_updated", handle }));
        }
        if (methodId === 7) {
            const hook = instance?.[gdclassHooks.notification[0]];
            if (!hook)
                return { status: "missing_instance", handle };
            return afterLifecycle(hook.call(instance, Number(args[0])), () => ({ status: "notified", handle }));
        }
        if (methodId === 4) {
            const hook = instance?.[gdclassHooks.input[0]];
            if (typeof hook !== "function") {
                return { status: "missing_instance", handle };
            }
            return afterLifecycle(hook.call(instance, args[0]), () => ({ status: "input_dispatched", handle }));
        }
        if (methodId === 5) {
            if (!registered || !instance) {
                return { status: "missing_instance", handle };
            }
            registered.timers.suspend();
            const exit = instance[gdclassHooks.exit_tree[0]];
            return afterLifecycle(exit?.call(instance), () => ({ status: "exited_tree", handle }));
        }
        throw new Error(`JSB_METHOD_NOT_BOUND: lifecycle method ${methodId}`);
    }
    /**
     * Register a native Godot ScriptInstance without running a lifecycle hook.
     *
     * Native ScriptLanguage drives `_ready` through
     * `dispatchTypedLifecycle`. Keeping construction separate from lifecycle
     * dispatch prevents a CommonJS bundle from running `_ready` twice (once at
     * registration and once for Godot's READY notification).
     */
    registerTypedInstance(handle, metadata = {}) {
        return this.registerBehaviourInstance(normalizeTypedLifecyclePayload(handle, metadata, undefined));
    }
    async unregisterTypedInstance(handle) {
        return this.unregisterNativeTypedInstance(handle);
    }
    resumeTypedInstance(handle) {
        this.syncSlotsToInstances();
        const registered = this.instances.get(handle);
        if (!registered || registered.destroying)
            return { status: "missing_instance", handle };
        registered.timers.resume();
        return { status: "entered_tree", handle };
    }
    restoreTypedInstancesAfterReload(handles) {
        this.syncSlotsToInstances();
        this.disableFastSlots();
        for (const handle of handles) {
            const registered = this.instances.get(handle);
            if (!registered)
                return { ok: false, errorCode: "ts_instance_missing", handle };
            const result = registered.instance[gdclassEvents.reload]?.();
            if (result != null && typeof result.then === "function") {
                void Promise.resolve(result).catch(() => { });
                return { ok: false, errorCode: "ts_reload_hook_must_be_synchronous", handle };
            }
        }
        return { ok: true };
    }
    hotPatchBehaviourClass(className, BehaviourClass) {
        if (!className || typeof BehaviourClass !== "function" || !BehaviourClass.prototype) {
            return false;
        }
        this.syncSlotsToInstances();
        this.disableFastSlots();
        this.fastFac0 = undefined;
        this.fastFac1 = undefined;
        this.fastRun0 = undefined;
        this.fastRun1 = undefined;
        const existingFactory = this.factories[className];
        const liveProto = existingFactory?._jsbProto;
        const nextProto = BehaviourClass.prototype;
        if (liveProto && typeof liveProto === "object" && liveProto !== nextProto) {
            const oldDescs = Object.getOwnPropertyDescriptors(liveProto);
            const newDescs = Object.getOwnPropertyDescriptors(nextProto);
            for (const key of Reflect.ownKeys(oldDescs)) {
                if (key === "constructor")
                    continue;
                const oldDesc = oldDescs[key];
                if (!(key in newDescs) && oldDesc?.configurable !== false) {
                    try {
                        Reflect.deleteProperty(liveProto, key);
                    }
                    catch {
                        // ignore non-deletable property
                    }
                }
            }
            for (const key of Reflect.ownKeys(newDescs)) {
                if (key === "constructor")
                    continue;
                const newDesc = newDescs[key];
                if (newDesc) {
                    try {
                        Object.defineProperty(liveProto, key, newDesc);
                    }
                    catch {
                        // ignore non-configurable property
                    }
                }
            }
            // Backfill only newly added instance fields (!(key in inst)) onto existing live instances
            // while strictly preserving all existing runtime field values.
            const nextNodeKeys = Object.keys(getGdClassMetadata(BehaviourClass)?.nodes ?? {});
            const nextNodeKeySet = new Set(nextNodeKeys);
            for (const registered of this.instances.values()) {
                if (registered.destroying)
                    continue;
                const inst = registered.instance;
                if (!inst || typeof inst !== "object" || Object.getPrototypeOf(inst) !== liveProto) {
                    continue;
                }
                unwrapShadowedGdNodeFields(inst, nextNodeKeys);
                try {
                    const instNode = inst.node;
                    const instCtx = (inst.context ?? this.runtimeContext);
                    const sample = new BehaviourClass(instNode, instCtx);
                    const sampleDescs = Object.getOwnPropertyDescriptors(sample);
                    for (const key of Reflect.ownKeys(sampleDescs)) {
                        if (key === "node" || key === "context" || nextNodeKeySet.has(key) || key in inst)
                            continue;
                        const desc = sampleDescs[key];
                        if (desc) {
                            Object.defineProperty(inst, key, desc);
                        }
                    }
                }
                catch {
                    // skip field backfill if custom constructor requires runtime-only preconditions
                }
            }
        }
        const patchedProto = liveProto && typeof liveProto === "object" ? liveProto : nextProto;
        const patchedNodeKeys = Object.keys(getGdClassMetadata(BehaviourClass)?.nodes ?? {});
        this.factories[className] = Object.defineProperty(((node, context) => {
            const created = new BehaviourClass(node, context);
            if (patchedProto !== nextProto) {
                Object.setPrototypeOf(created, patchedProto);
            }
            if (patchedNodeKeys.length > 0) {
                unwrapShadowedGdNodeFields(created, patchedNodeKeys);
            }
            return created;
        }), "_jsbProto", { value: patchedProto, configurable: true });
        return true;
    }
    getInstance(handle) {
        this.syncSlotsToInstances();
        this.disableFastSlots();
        return this.instances.get(handle)?.instance;
    }
    getInstanceForExport(handle) {
        let record = this.instances.get(handle);
        if (!record || (this.slotCtrl && this.slotCtrl[3] !== 0)) {
            this.syncSlotsToInstances();
            record = this.instances.get(handle);
        }
        return record && !record.destroying ? record.instance : undefined;
    }
    resolveComponentForTarget(rawTarget, ComponentClass) {
        const nodeObj = unwrapRawGodotNode(rawTarget);
        if (!nodeObj)
            return null;
        this.syncSlotsToInstances();
        const targetClassName = getGdClassMetadata(ComponentClass)?.name ||
            (typeof ComponentClass === "function" ? ComponentClass.name : "");
        const liveProtoForClass = targetClassName
            ? this.factories[targetClassName]?._jsbProto
            : undefined;
        const matchesClass = (inst) => {
            if (!inst || typeof inst !== "object")
                return false;
            if (typeof ComponentClass === "function" && inst instanceof ComponentClass)
                return true;
            if (liveProtoForClass && Object.getPrototypeOf(inst) === liveProtoForClass)
                return true;
            const ctor = inst.constructor;
            const ctorName = (ctor ? getGdClassMetadata(ctor)?.name : undefined) ||
                ctor?.name;
            return Boolean(targetClassName && ctorName === targetClassName);
        };
        const idStr = getRawNodeInstanceIdString(rawTarget);
        if (idStr && targetClassName) {
            const direct = this.instances.get(`${targetClassName}_${idStr}`);
            if (direct && !direct.destroying && matchesClass(direct.instance)) {
                return direct.instance;
            }
        }
        const idSuffix = idStr ? `_${idStr}` : "";
        for (const [handle, reg] of this.instances) {
            if (reg.destroying)
                continue;
            const instNodeRaw = unwrapRawGodotNode(reg.instance.node);
            const sameOwner = (idSuffix !== "" && (handle.endsWith(idSuffix) || getRawNodeInstanceIdString(reg.instance) === idStr)) ||
                instNodeRaw === nodeObj;
            if (sameOwner && matchesClass(reg.instance)) {
                return reg.instance;
            }
        }
        return null;
    }
    get snapshot() {
        this.syncSlotsToInstances();
        const flags = this.slotFlags;
        const startedHandles = [...this.instances]
            .filter(([, registered]) => {
            if (registered.started)
                return true;
            if (registered.slotIdx !== undefined &&
                flags !== undefined &&
                registered.slotIdx < flags.length &&
                (flags[registered.slotIdx] & 64) !== 0) {
                registered.started = true;
                return true;
            }
            return false;
        })
            .map(([handle]) => handle)
            .sort();
        return {
            instanceCount: this.instances.size,
            handles: [...this.instances.keys()].sort(),
            startedInstanceCount: startedHandles.length,
            startedHandles,
        };
    }
    startBehaviour(payload) {
        const handle = String(payload.handle ?? "");
        const registration = this.registerBehaviourInstance(payload);
        if (registration.status !== "registered") {
            return registration;
        }
        const registered = this.instances.get(handle);
        if (!registered) {
            return { status: "missing_instance", handle };
        }
        return this.startRegisteredBehaviour(handle, registered);
    }
    startRegisteredBehaviour(handle, registered) {
        if (registered.started ||
            (registered.slotIdx !== undefined &&
                this.slotFlags !== undefined &&
                registered.slotIdx < this.slotFlags.length &&
                (this.slotFlags[registered.slotIdx] & 64) !== 0)) {
            registered.started = true;
            return { status: "already_started", handle };
        }
        const instance = registered.instance;
        const ready = instance[gdclassHooks.start[0]];
        return afterLifecycle(ready?.call(instance), () => {
            registered.started = true;
            return { status: "started", handle };
        });
    }
    registerBehaviourInstance(payload) {
        const className = String(payload.className ?? "");
        const handle = String(payload.handle ?? "");
        if (!className || !handle) {
            return { status: "missing_start_payload", handle: handle || undefined };
        }
        this.syncSlotsToInstances();
        if (this.instances.has(handle)) {
            return { status: "already_registered", handle };
        }
        const factory = this.factories[className];
        if (typeof factory !== "function") {
            return { status: "missing_factory", handle };
        }
        const mb = wrapBehaviourObject(payload.object);
        const timers = new BehaviourTimers(this.timerHostConfig, payload.runtimeInTree !== false);
        try {
            const instance = factory(mb, timers);
            const exportedProps = payload.exportedProperties;
            if (exportedProps && typeof exportedProps === "object" && !Array.isArray(exportedProps)) {
                const targetRecord = instance;
                for (const [propKey, propVal] of Object.entries(exportedProps)) {
                    targetRecord[propKey] = decodeExportedPropertyValue(propVal);
                }
            }
            this.instances.set(handle, { instance, timers, started: false, destroying: false, inMap: true });
        }
        catch (error) {
            timers.suspend();
            throw error;
        }
        return { status: "registered", handle };
    }
    async updateBehaviour(event) {
        const payload = event.payload ?? {};
        const handle = String(payload.handle ?? "");
        this.syncSlotsToInstances();
        const instance = this.instances.get(handle)?.instance;
        const update = instance?.[gdclassHooks.update[0]];
        if (typeof update !== "function") {
            return { status: "missing_instance", handle };
        }
        const delta = typeof payload.delta === "number" ? payload.delta : undefined;
        await update.call(instance, delta);
        return { status: "updated", handle };
    }
    unregisterNativeTypedInstance(handle) {
        this.syncSlotsToInstances();
        const registered = this.instances.get(handle);
        if (!registered || registered.destroying) {
            return { status: "missing_instance", handle };
        }
        registered.destroying = true;
        if (registered.slotIdx !== undefined && registered.slotIdx >= 0) {
            this.slotRecords[registered.slotIdx] = undefined;
            if (this.slotHandles !== undefined) {
                this.slotHandles[registered.slotIdx] = undefined;
            }
            if (this.slotFlags !== undefined && registered.slotIdx < this.slotFlags.length) {
                this.slotFlags[registered.slotIdx] = 2;
            }
        }
        const finish = () => {
            this.instances.delete(handle);
            return { status: "destroyed", handle };
        };
        try {
            registered.timers.suspend();
            runBehaviourCleanups(registered.instance);
            const cleanup = registered.instance[cleanupHook]?.();
            return cleanup === undefined ? finish() : Promise.resolve(cleanup).then(finish, error => {
                finish();
                throw error;
            });
        }
        catch (error) {
            finish();
            throw error;
        }
    }
}
exports.GodotJsBehaviourHost = GodotJsBehaviourHost;
GodotJsBehaviourHost.prototype.receiveEvent.__godottsxDefaultHostReceiveEvent = true;
function dispatchTypedLifecycle(instance, methodId, args = []) {
    if (!instance) {
        throw new Error("JSB_OBJECT_DISPOSED: script instance is not registered");
    }
    if (methodId === 1)
        return (instance[gdclassHooks.start[0]])?.call(instance);
    if (methodId === 2)
        return (instance[gdclassHooks.update[0]])?.call(instance, Number(args[0] ?? 0));
    if (methodId === 3)
        return (instance[gdclassHooks.physics_update[0]])?.call(instance, Number(args[0] ?? 0));
    if (methodId === 7)
        return instance[gdclassHooks.notification[0]]?.(Number(args[0]));
    if (methodId === 4)
        return (instance[gdclassHooks.input[0]])?.call(instance, args[0]);
    if (methodId === 5)
        return (instance[gdclassHooks.exit_tree[0]])?.call(instance);
    throw new Error(`JSB_METHOD_NOT_BOUND: lifecycle method ${methodId}`);
}
function createDefaultGodotBehaviourContext() {
    const typedBridge = (0, godot_typed_api_js_1.createGlobalTypedBindingBridge)();
    return {
        typedBridge,
        CS: createGodotCSNamespace(),
        now: () => Date.now(),
        setTimeout: (callback, ms) => {
            if (typeof setTimeout === "function") {
                return setTimeout(callback, ms);
            }
            callback();
            return undefined;
        },
    };
}
function createGodotBehaviourContext(options = {}) {
    const normalized = options && "call" in options && typeof options.call === "function" && !("typedBridge" in contextOrOptionsGuard(options))
        ? { typedBridge: options }
        : options;
    const typedBridge = normalized.typedBridge ?? (0, godot_typed_api_js_1.createGlobalTypedBindingBridge)();
    const context = {
        typedBridge,
        CS: normalized.CS ?? createGodotCSNamespace(),
        now: normalized.now ?? (() => Date.now()),
        setTimeout: normalized.setTimeout ?? ((callback, ms) => {
            if (typeof setTimeout === "function")
                return setTimeout(callback, ms);
            callback();
            return undefined;
        }),
        recordEvent: normalized.recordEvent,
    };
    (0, godot_runtime_context_js_1.setGodotRuntimeBridge)(typedBridge);
    return context;
}
function contextOrOptionsGuard(options) {
    return options;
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
const getLifecycleDescriptor = Object.getOwnPropertyDescriptor;
const getLifecyclePrototype = Object.getPrototypeOf;
const hasLifecycleOwnProperty = Object.hasOwn;
const stockTypedLifecycle = GodotJsBehaviourHost.prototype.dispatchTypedLifecycle;
const stockNativeTypedLifecycle = GodotJsBehaviourHost.prototype.dispatchNativeTypedLifecycle;
const stockRegisterTypedInstance = GodotJsBehaviourHost.prototype.registerTypedInstance;
const stockResumeTypedInstance = GodotJsBehaviourHost.prototype.resumeTypedInstance;
const stockUnregisterTypedInstance = GodotJsBehaviourHost.prototype.unregisterTypedInstance;
const stockUnregisterNativeTypedInstance = GodotJsBehaviourHost.prototype.unregisterNativeTypedInstance;
const lifecycleFunctionPrototype = Function.prototype;
const stockLifecycleCall = lifecycleFunctionPrototype.call;
const lifecycleMapPrototype = Map.prototype;
const stockLifecycleMapGet = lifecycleMapPrototype.get;
const stockLifecycleMapHas = lifecycleMapPrototype.has;
const stockLifecycleMapSet = lifecycleMapPrototype.set;
const stockLifecycleMapDelete = lifecycleMapPrototype.delete;
function getLifecycleData(object, key) {
    const descriptor = getLifecycleDescriptor(object, key);
    return descriptor && hasLifecycleOwnProperty(descriptor, "value") ? descriptor.value : undefined;
}
function wrapBehaviourObject(value) {
    if (value instanceof GodotObjectRef)
        return value;
    if (isNativeTypedGodotObject(value))
        return new GodotObjectRef(value);
    throw new TypeError("JSB_OBJECT_DISPOSED: lifecycle payload must contain an engine-returned NativeTypedGodotObject.");
}
const verifiedBehaviourNativePrototypes = new WeakSet();
let hotBehaviourProto0 = null;
let hotBehaviourProto1 = null;
let hotBehaviourProto2 = null;
let hotBehaviourProto3 = null;
let hotBehaviourProto4 = null;
let hotBehaviourProto5 = null;
let hotBehaviourProto6 = null;
let hotBehaviourProto7 = null;
let nextHotBehaviourProtoSlot = 0;
function rememberBehaviourNativeProto(proto) {
    verifiedBehaviourNativePrototypes.add(proto);
    if (proto === hotBehaviourProto0 ||
        proto === hotBehaviourProto1 ||
        proto === hotBehaviourProto2 ||
        proto === hotBehaviourProto3 ||
        proto === hotBehaviourProto4 ||
        proto === hotBehaviourProto5 ||
        proto === hotBehaviourProto6 ||
        proto === hotBehaviourProto7) {
        return;
    }
    const slot = nextHotBehaviourProtoSlot;
    nextHotBehaviourProtoSlot = (slot + 1) & 7;
    if (slot === 0)
        hotBehaviourProto0 = proto;
    else if (slot === 1)
        hotBehaviourProto1 = proto;
    else if (slot === 2)
        hotBehaviourProto2 = proto;
    else if (slot === 3)
        hotBehaviourProto3 = proto;
    else if (slot === 4)
        hotBehaviourProto4 = proto;
    else if (slot === 5)
        hotBehaviourProto5 = proto;
    else if (slot === 6)
        hotBehaviourProto6 = proto;
    else
        hotBehaviourProto7 = proto;
}
function isNativeTypedGodotObject(value) {
    if (!value || typeof value !== "object")
        return false;
    const proto = getLifecyclePrototype(value);
    if (proto !== null &&
        (proto === hotBehaviourProto0 ||
            proto === hotBehaviourProto1 ||
            proto === hotBehaviourProto2 ||
            proto === hotBehaviourProto3 ||
            proto === hotBehaviourProto4 ||
            proto === hotBehaviourProto5 ||
            proto === hotBehaviourProto6 ||
            proto === hotBehaviourProto7 ||
            verifiedBehaviourNativePrototypes.has(proto)) &&
        !hasLifecycleOwnProperty(value, "call")) {
        return true;
    }
    if (Array.isArray(value))
        return false;
    const candidate = value;
    const hasCall = typeof candidate.call === "function";
    if (hasCall &&
        proto !== null &&
        proto !== Object.prototype &&
        !hasLifecycleOwnProperty(value, "call")) {
        rememberBehaviourNativeProto(proto);
        return true;
    }
    return (hasCall ||
        typeof candidate.getInstanceId === "function" ||
        typeof candidate.getClass === "function" ||
        typeof candidate.free === "function");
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
function decodeExportedPropertyValue(raw) {
    if (!raw || typeof raw !== "object")
        return raw;
    const record = raw;
    const tag = record.__godotExportType;
    if (typeof tag !== "string")
        return raw;
    if (tag === "Vector2")
        return new godot_typed_api_js_1.Vector2(Number(record.x ?? 0), Number(record.y ?? 0));
    if (tag === "Vector2i")
        return new godot_typed_api_js_1.Vector2i(Number(record.x ?? 0) | 0, Number(record.y ?? 0) | 0);
    if (tag === "Vector3")
        return new godot_typed_api_js_1.Vector3(Number(record.x ?? 0), Number(record.y ?? 0), Number(record.z ?? 0));
    if (tag === "Vector3i")
        return new godot_typed_api_js_1.Vector3i(Number(record.x ?? 0) | 0, Number(record.y ?? 0) | 0, Number(record.z ?? 0) | 0);
    if (tag === "Vector4")
        return new godot_typed_api_js_1.Vector4(Number(record.x ?? 0), Number(record.y ?? 0), Number(record.z ?? 0), Number(record.w ?? 0));
    if (tag === "Color")
        return new godot_typed_api_js_1.Color(Number(record.r ?? 1), Number(record.g ?? 1), Number(record.b ?? 1), Number(record.a ?? 1));
    if (tag === "Rect2") {
        return new godot_typed_api_js_1.Rect2(new godot_typed_api_js_1.Vector2(Number(record.x ?? 0), Number(record.y ?? 0)), new godot_typed_api_js_1.Vector2(Number(record.width ?? 0), Number(record.height ?? 0)));
    }
    if (tag === "Rect2i") {
        return new godot_typed_api_js_1.Rect2i(new godot_typed_api_js_1.Vector2i(Number(record.x ?? 0) | 0, Number(record.y ?? 0) | 0), new godot_typed_api_js_1.Vector2i(Number(record.width ?? 0) | 0, Number(record.height ?? 0) | 0));
    }
    if (tag === "NodePath")
        return String(record.path ?? "");
    if (tag === "Object")
        return record.objectRef ?? null;
    return raw;
}
const gdClassMetadataStore = new WeakMap();
function ensureGdClassMetadata(target) {
    let entry = gdClassMetadataStore.get(target);
    if (!entry) {
        entry = { exports: {}, signals: [], nodes: {} };
        gdClassMetadataStore.set(target, entry);
    }
    return entry;
}
function getGdClassMetadata(target) {
    return gdClassMetadataStore.get(target);
}
function gdclass(nameOrOptions, _context) {
    const apply = (ctor, opts) => {
        const entry = ensureGdClassMetadata(ctor);
        if (typeof opts === "string") {
            entry.name = opts;
        }
        else if (opts && typeof opts === "object") {
            if (opts.name)
                entry.name = opts.name;
            if (opts.base)
                entry.base = opts.base;
            if (opts.tool !== undefined)
                entry.tool = opts.tool;
            if (opts.manifest !== undefined)
                entry.manifest = opts.manifest;
            if (opts.runtime !== undefined)
                entry.runtime = opts.runtime;
            if (opts.autoProcess !== undefined)
                entry.autoProcess = opts.autoProcess;
            if (opts.lifecycle !== undefined)
                entry.lifecycle = opts.lifecycle;
        }
        if (!entry.name && typeof ctor.name === "string") {
            entry.name = ctor.name;
        }
        const g = globalThis;
        if (entry.name && typeof g.__jb_gdclasses === "object" && g.__jb_gdclasses !== null) {
            g.__jb_gdclasses[entry.name] = ctor;
        }
    };
    if (typeof nameOrOptions === "function") {
        apply(nameOrOptions, undefined);
        return undefined;
    }
    return (target, _ctx) => {
        apply(target, nameOrOptions);
    };
}
function gdtool(targetOrUnused, _context) {
    const apply = (ctor) => {
        ensureGdClassMetadata(ctor).tool = true;
    };
    if (typeof targetOrUnused === "function") {
        apply(targetOrUnused);
        return undefined;
    }
    return (target, _ctx) => {
        apply(target);
    };
}
function fast(targetOrOptsOrFn, propertyKey, descriptor) {
    const recordFast = (owner, name) => {
        const entry = ensureGdClassMetadata(owner);
        const list = entry.fastMethods ?? (entry.fastMethods = []);
        const key = String(name);
        if (!list.includes(key))
            list.push(key);
    };
    // Stage-3 method decorator `@fast` without parens: `(methodFn, context)`
    if (typeof targetOrOptsOrFn === "function" &&
        propertyKey &&
        typeof propertyKey === "object" &&
        propertyKey.name !== undefined) {
        const methodName = propertyKey.name;
        if (typeof propertyKey.addInitializer === "function") {
            propertyKey.addInitializer(function () {
                if (this && typeof this === "object") {
                    const ctor = this.constructor;
                    if (ctor && typeof ctor === "function")
                        recordFast(ctor, methodName);
                }
            });
        }
        return targetOrOptsOrFn;
    }
    // Direct function wrapper `export const step = fast(function step(...) {})`
    if (typeof targetOrOptsOrFn === "function" && propertyKey === undefined) {
        return targetOrOptsOrFn;
    }
    // Legacy TS experimentalDecorators `@fast` without parens: `(proto, propKey, descriptor)`
    if (targetOrOptsOrFn &&
        typeof targetOrOptsOrFn === "object" &&
        (typeof propertyKey === "string" || typeof propertyKey === "symbol")) {
        const ctor = targetOrOptsOrFn.constructor ?? targetOrOptsOrFn;
        recordFast(ctor, propertyKey);
        return descriptor;
    }
    // Factory `@fast(...)`
    return (target, keyOrCtx, desc) => {
        if (target && typeof target === "object" && (typeof keyOrCtx === "string" || typeof keyOrCtx === "symbol")) {
            const ctor = target.constructor ?? target;
            recordFast(ctor, keyOrCtx);
            return desc;
        }
        if (typeof target === "function" && keyOrCtx && typeof keyOrCtx === "object" && keyOrCtx.name !== undefined) {
            const methodName = keyOrCtx.name;
            if (typeof keyOrCtx.addInitializer === "function") {
                keyOrCtx.addInitializer(function () {
                    if (this && typeof this === "object") {
                        const ctor = this.constructor;
                        if (ctor && typeof ctor === "function")
                            recordFast(ctor, methodName);
                    }
                });
            }
            return target;
        }
        return desc;
    };
}
exports.hotpath = fast;
function assertFast(cond, code = 1) {
    if (!cond) {
        throw new Error(`JB_ASSERT_FAST_FAILED:${code}`);
    }
}
function gdexport(typeOrOptions, propertyKey) {
    const recordProp = (owner, key, spec) => {
        if (typeof key !== "string" && typeof key !== "symbol")
            return;
        ensureGdClassMetadata(owner).exports[String(key)] = spec;
    };
    if (typeOrOptions &&
        typeof typeOrOptions === "object" &&
        (typeof propertyKey === "string" || typeof propertyKey === "symbol")) {
        const ctor = typeOrOptions.constructor ?? typeOrOptions;
        recordProp(ctor, propertyKey, {});
        return undefined;
    }
    const spec = (typeof typeOrOptions === "string" || (typeOrOptions && typeof typeOrOptions === "object"))
        ? typeOrOptions
        : {};
    return (target, keyOrContext) => {
        if (target && typeof target === "object" && (typeof keyOrContext === "string" || typeof keyOrContext === "symbol")) {
            const ctor = target.constructor ?? target;
            recordProp(ctor, keyOrContext, spec);
            return;
        }
        if (keyOrContext && typeof keyOrContext === "object" && keyOrContext.name !== undefined) {
            if (target && typeof target === "object") {
                recordProp(target, keyOrContext.name, spec);
            }
            else if (typeof keyOrContext.addInitializer === "function") {
                const propName = keyOrContext.name;
                keyOrContext.addInitializer(function () {
                    if (this && typeof this === "object") {
                        const ctor = this.constructor;
                        if (ctor && typeof ctor === "function") {
                            recordProp(ctor, propName, spec);
                        }
                    }
                });
            }
        }
    };
}
function gdsignal(nameOrTarget, argsOrPropertyKey) {
    const recordSignal = (owner, name) => {
        const entry = ensureGdClassMetadata(owner);
        if (!entry.signals.includes(name))
            entry.signals.push(name);
    };
    if (typeof nameOrTarget === "string") {
        void argsOrPropertyKey;
        return (target, keyOrContext) => {
            if (typeof target === "function" && (!keyOrContext || (typeof keyOrContext === "object" && keyOrContext.kind === "class"))) {
                recordSignal(target, nameOrTarget);
                return;
            }
            if (target && typeof target === "object") {
                const ctor = target.constructor ?? target;
                recordSignal(ctor, nameOrTarget);
                return;
            }
            if (keyOrContext && typeof keyOrContext === "object" && typeof keyOrContext.addInitializer === "function") {
                keyOrContext.addInitializer(function () {
                    if (this && typeof this === "object") {
                        const ctor = this.constructor;
                        if (ctor && typeof ctor === "function") {
                            recordSignal(ctor, nameOrTarget);
                        }
                    }
                });
            }
        };
    }
    if (nameOrTarget && typeof nameOrTarget === "object" && (typeof argsOrPropertyKey === "string" || typeof argsOrPropertyKey === "symbol")) {
        const ctor = nameOrTarget.constructor ?? nameOrTarget;
        recordSignal(ctor, String(argsOrPropertyKey));
        return undefined;
    }
    return (target, keyOrContext) => {
        if (target && typeof target === "object" && (typeof keyOrContext === "string" || typeof keyOrContext === "symbol")) {
            const ctor = target.constructor ?? target;
            recordSignal(ctor, String(keyOrContext));
            return;
        }
        if (keyOrContext && typeof keyOrContext === "object" && keyOrContext.name !== undefined) {
            if (target && typeof target === "object") {
                recordSignal(target, String(keyOrContext.name));
            }
            else if (typeof keyOrContext.addInitializer === "function") {
                const sigName = String(keyOrContext.name);
                keyOrContext.addInitializer(function () {
                    if (this && typeof this === "object") {
                        const ctor = this.constructor;
                        if (ctor && typeof ctor === "function") {
                            recordSignal(ctor, sigName);
                        }
                    }
                });
            }
        }
    };
}
function installGdNodeAccessor(proto, propKey, nodePath) {
    Object.defineProperty(proto, propKey, {
        configurable: true,
        enumerable: true,
        get() {
            let found = null;
            if (this && typeof this.$ === "function") {
                found = this.$(nodePath);
            }
            else if (this && this.node && this.node.nativeObject && typeof this.node.nativeObject.getNodeOrNull === "function") {
                found = this.node.nativeObject.getNodeOrNull(nodePath) ?? null;
            }
            if (found !== null && found !== undefined && this && typeof this === "object") {
                Object.defineProperty(this, propKey, {
                    value: found,
                    writable: true,
                    enumerable: true,
                    configurable: true,
                });
            }
            return found;
        },
        set(val) {
            if (val === null || val === undefined) {
                return;
            }
            if (this && typeof this === "object") {
                Object.defineProperty(this, propKey, {
                    value: val,
                    writable: true,
                    enumerable: true,
                    configurable: true,
                });
            }
        },
    });
}
function gdnode(pathOrTarget, propertyKey) {
    const bindToProto = (proto, key, explicitPath) => {
        const resolvedPath = explicitPath && explicitPath.length > 0 ? explicitPath : String(key);
        const ctor = proto.constructor ?? proto;
        ensureGdClassMetadata(ctor).nodes[String(key)] = resolvedPath;
        installGdNodeAccessor(proto, key, resolvedPath);
    };
    if (pathOrTarget &&
        typeof pathOrTarget === "object" &&
        (typeof propertyKey === "string" || typeof propertyKey === "symbol")) {
        bindToProto(pathOrTarget, propertyKey, undefined);
        return undefined;
    }
    const explicitPath = typeof pathOrTarget === "string" ? pathOrTarget : undefined;
    return (target, keyOrContext) => {
        if (target && typeof target === "object" && (typeof keyOrContext === "string" || typeof keyOrContext === "symbol")) {
            bindToProto(target, keyOrContext, explicitPath);
            return;
        }
        if (keyOrContext && typeof keyOrContext === "object" && keyOrContext.name !== undefined) {
            const propKey = keyOrContext.name;
            if (target && typeof target === "object") {
                bindToProto(target, propKey, explicitPath);
            }
            else if (typeof keyOrContext.addInitializer === "function") {
                keyOrContext.addInitializer(function () {
                    if (this && typeof this === "object") {
                        const proto = Object.getPrototypeOf(this);
                        if (proto && proto !== Object.prototype && !Object.prototype.hasOwnProperty.call(proto, propKey)) {
                            bindToProto(proto, propKey, explicitPath);
                        }
                    }
                });
            }
        }
    };
}
function installGdCompAccessor(proto, propKey, ComponentClass, explicitPath) {
    Object.defineProperty(proto, propKey, {
        configurable: true,
        enumerable: true,
        get() {
            if (!this || typeof this.getScriptInstance !== "function")
                return null;
            const host = resolveOwningBehaviourHost(this.context);
            const owner = unwrapRawGodotNode(this.node);
            const path = explicitPath ?? String(propKey);
            const target = path === "." ? owner : owner?.getNodeOrNull?.(path);
            const direct = this.getScriptInstance(target, ComponentClass);
            if (explicitPath || direct || !host || !owner)
                return direct;
            const onSelf = this.getScriptInstance(owner, ComponentClass);
            if (onSelf)
                return onSelf;
            for (let i = 0; i < (owner.getChildCount?.() ?? 0); i++) {
                const child = this.getScriptInstance(owner.getChild(i), ComponentClass);
                if (child)
                    return child;
            }
            return null;
        },
        set(val) {
            if (val === null || val === undefined)
                return;
            if (this && typeof this === "object") {
                Object.defineProperty(this, propKey, {
                    value: val,
                    writable: true,
                    enumerable: true,
                    configurable: true,
                });
            }
        },
    });
}
/**
 * 自动绑定目标节点上的 TypeScript 组件实例（纯 V8 内存直取，支持完整方法补全、F12 跳转与 HMR 热更新）。
 * 例：`@gdcomp(PlayerController, "../Player") player!: PlayerController;`
 */
function gdcomp(ComponentClass, nodePath) {
    const bindComp = (proto, key) => {
        const ctor = proto.constructor ?? proto;
        ensureGdClassMetadata(ctor).nodes[String(key)] = explicitPath ?? String(key);
        installGdCompAccessor(proto, key, ComponentClass, explicitPath);
    };
    const explicitPath = typeof nodePath === "string" && nodePath.length > 0 ? nodePath : undefined;
    return (target, keyOrContext) => {
        if (target && typeof target === "object" && (typeof keyOrContext === "string" || typeof keyOrContext === "symbol")) {
            bindComp(target, keyOrContext);
            return;
        }
        if (keyOrContext && typeof keyOrContext === "object" && keyOrContext.name !== undefined) {
            const propKey = keyOrContext.name;
            if (target && typeof target === "object") {
                bindComp(target, propKey);
            }
            else if (typeof keyOrContext.addInitializer === "function") {
                keyOrContext.addInitializer(function () {
                    if (this && typeof this === "object") {
                        const proto = Object.getPrototypeOf(this);
                        if (proto && proto !== Object.prototype && !Object.prototype.hasOwnProperty.call(proto, propKey)) {
                            bindComp(proto, propKey);
                        }
                    }
                });
            }
        }
    };
}
/**
 * 将 Godot 原生节点对象桥接转换为其挂载的 TypeScript 脚本实例（对标 GDScript `node as MyClass` / C# `GetNode<MyClass>()`）。
 */
function asScript(godotObject, ScriptClass) {
    if (!godotObject)
        return null;
    if (typeof ScriptClass === "function" && godotObject instanceof ScriptClass) {
        return godotObject;
    }
    return latestActiveBehaviourHost ? latestActiveBehaviourHost.resolveComponentForTarget(godotObject, ScriptClass) : null;
}
class GodotTsEditorPlugin {
    onEnterTree(host) {
        this.host = host;
    }
    onExitTree() {
        this.host = undefined;
    }
    onSelectionChanged(_nodes) { }
}
exports.GodotTsEditorPlugin = GodotTsEditorPlugin;
class GodotTsInspectorPlugin {
    parseProperty(_object, _type, _name) {
        return false;
    }
}
exports.GodotTsInspectorPlugin = GodotTsInspectorPlugin;
const registeredEditorPlugins = new Map();
function registerEditorPlugin(name, pluginCtor) {
    const trimmed = String(name ?? "").trim();
    if (!trimmed || typeof pluginCtor !== "function") {
        throw new Error("registerEditorPlugin requires a non-empty name and constructor");
    }
    registeredEditorPlugins.set(trimmed, pluginCtor);
}
function getRegisteredEditorPlugins() {
    const out = [];
    for (const [name, ctor] of registeredEditorPlugins.entries()) {
        out.push({ name, ctor });
    }
    return out;
}
