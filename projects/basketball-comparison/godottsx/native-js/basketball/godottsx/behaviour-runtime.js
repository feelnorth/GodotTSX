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
const RESOLVED_ZERO = Promise.resolve(0);
const RESOLVED_TRUE = Promise.resolve(true);
const RESOLVED_FALSE = Promise.resolve(false);
const InputSingleton = godot_typed_generated_js_1.Input;
const stockIsMouseButtonPressed = InputSingleton.isMouseButtonPressed;
const globalInputScope = globalThis;
const origPromiseProto = Promise.prototype;
const origPromiseThen = origPromiseProto.then;
const kTrustedNativeRef = Symbol();
const EMPTY_INPUT_STATE = new Int32Array(2);
const EMPTY_EXPECTED_NAMESPACE = {};
const initTypedNs = globalInputScope.__godottsxTypedGodot;
const initFastHost = globalInputScope.__godottsxFastSingletonHost;
const hasInitFastInput = Boolean(initTypedNs) &&
    typeof initTypedNs === "object" &&
    typeof initTypedNs.callSingletonTypedMethod === "function" &&
    Boolean(initFastHost) &&
    typeof initFastHost === "object" &&
    typeof initFastHost.boolInt1 === "function";
const initInputState = hasInitFastInput &&
    initFastHost.inputState instanceof Int32Array &&
    initFastHost.inputState.length >= 2
    ? initFastHost.inputState
    : EMPTY_INPUT_STATE;
if (initInputState !== EMPTY_INPUT_STATE && initInputState[0] === 0) {
    initInputState[0] = 1;
}
let boundFastHost = hasInitFastInput ? initFastHost : undefined;
let boundInputState = initInputState;
let boundExpectedNamespace = hasInitFastInput ? initTypedNs : EMPTY_EXPECTED_NAMESPACE;
let boundExpectedStockSingleton = hasInitFastInput ? initTypedNs.callSingletonTypedMethod : undefined;
let fastInputWarmed = false;
function warmFastInputOnce() {
    if (fastInputWarmed || boundInputState === EMPTY_INPUT_STATE)
        return;
    fastInputWarmed = true;
    const saved1 = boundInputState[1];
    const warm = new GodotInputFacade();
    try {
        for (let i = 0; i < 600; i += 1) {
            boundInputState[1] = i < 4 && (i & 1) === 0 ? 0x20000001 : 0x20000000;
            warm.getTouchCount();
            warm.GetMouseButtonDown(1);
            warm.GetMouseButton(1);
            warm.GetMouseButtonUp(1);
        }
    }
    finally {
        boundInputState[1] = saved1;
    }
}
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
            const nextState = fh.inputState instanceof Int32Array && fh.inputState.length >= 2
                ? fh.inputState
                : EMPTY_INPUT_STATE;
            if (boundExpectedNamespace !== ns)
                boundExpectedNamespace = ns;
            if (boundExpectedStockSingleton !== ns.callSingletonTypedMethod) {
                boundExpectedStockSingleton = ns.callSingletonTypedMethod;
            }
            if (boundFastHost !== fh)
                boundFastHost = fh;
            if (boundInputState !== nextState)
                boundInputState = nextState;
            if (nextState !== EMPTY_INPUT_STATE && nextState[0] === 0) {
                nextState[0] = 1;
            }
            warmFastInputOnce();
        }
    }
    sampleButtonPressedSlow(button) {
        if (InputSingleton.isMouseButtonPressed === stockIsMouseButtonPressed) {
            if (typeof __godottsxTypedGodot === "object" &&
                __godottsxTypedGodot === boundExpectedNamespace &&
                boundExpectedNamespace.callSingletonTypedMethod === boundExpectedStockSingleton) {
                if (button >= 1 && button <= 29 && boundInputState !== EMPTY_INPUT_STATE) {
                    if (boundInputState[0] === 0) {
                        boundInputState[0] = 1;
                    }
                    const w = boundInputState[1];
                    if ((w & 0x20000000) !== 0) {
                        return (w & (1 << (button - 1))) !== 0;
                    }
                }
                if (boundFastHost !== undefined) {
                    const fastRes = boundFastHost.boolInt1(1026, 213012, button);
                    if (fastRes >= 0) {
                        return fastRes === 1;
                    }
                }
            }
            else if (typeof godot_typed_api_js_1.tryFastSingletonBoolInt1 === "function") {
                const fastRes = (0, godot_typed_api_js_1.tryFastSingletonBoolInt1)(1026, 213012, button);
                if (fastRes >= 0) {
                    return fastRes === 1;
                }
            }
            return stockIsMouseButtonPressed(button);
        }
        return InputSingleton.isMouseButtonPressed(button);
    }
    getMouseButtonDownSlow(button) {
        if ((button | 0) === button && button >= 0 && button <= 30) {
            let pressed;
            if (button >= 1 &&
                button <= 29 &&
                InputSingleton.isMouseButtonPressed === stockIsMouseButtonPressed) {
                const w = boundInputState[1];
                if ((w & 0x20000000) !== 0 &&
                    typeof __godottsxTypedGodot === "object" &&
                    __godottsxTypedGodot === boundExpectedNamespace &&
                    boundExpectedNamespace.callSingletonTypedMethod === boundExpectedStockSingleton) {
                    pressed = (w & (1 << (button - 1))) !== 0;
                }
                else {
                    pressed = this.sampleButtonPressedSlow(button);
                }
            }
            else {
                pressed = this.sampleButtonPressedSlow(button);
            }
            const bit = 1 << button;
            const previous = (this.downMask & bit) !== 0;
            if (pressed !== previous) {
                this.downMask ^= bit;
                return pressed ? RESOLVED_TRUE : RESOLVED_FALSE;
            }
            return RESOLVED_FALSE;
        }
        const pressed = InputSingleton.isMouseButtonPressed(button);
        const map = this.downOverflow ?? (this.downOverflow = new Map());
        const previous = map.get(button) ?? false;
        map.set(button, pressed);
        return pressed && !previous ? RESOLVED_TRUE : RESOLVED_FALSE;
    }
    getMouseButtonUpSlow(button) {
        if ((button | 0) === button && button >= 0 && button <= 30) {
            let pressed;
            if (button >= 1 &&
                button <= 29 &&
                InputSingleton.isMouseButtonPressed === stockIsMouseButtonPressed) {
                const w = boundInputState[1];
                if ((w & 0x20000000) !== 0 &&
                    typeof __godottsxTypedGodot === "object" &&
                    __godottsxTypedGodot === boundExpectedNamespace &&
                    boundExpectedNamespace.callSingletonTypedMethod === boundExpectedStockSingleton) {
                    pressed = (w & (1 << (button - 1))) !== 0;
                }
                else {
                    pressed = this.sampleButtonPressedSlow(button);
                }
            }
            else {
                pressed = this.sampleButtonPressedSlow(button);
            }
            const bit = 1 << button;
            const previous = (this.upMask & bit) !== 0;
            if (pressed !== previous) {
                this.upMask ^= bit;
                return !pressed ? RESOLVED_TRUE : RESOLVED_FALSE;
            }
            return RESOLVED_FALSE;
        }
        const pressed = InputSingleton.isMouseButtonPressed(button);
        const map = this.upOverflow ?? (this.upOverflow = new Map());
        const previous = map.get(button) ?? false;
        map.set(button, pressed);
        return !pressed && previous ? RESOLVED_TRUE : RESOLVED_FALSE;
    }
    GetMouseButtonDown(button) {
        if (button === 1) {
            const w = boundInputState[1];
            if ((w & 0x20000000) !== 0 &&
                InputSingleton.isMouseButtonPressed === stockIsMouseButtonPressed &&
                globalInputScope.__godottsxTypedGodot === boundExpectedNamespace &&
                boundExpectedNamespace.callSingletonTypedMethod === boundExpectedStockSingleton) {
                const pressedBit = (w & 1) << 1;
                if (pressedBit !== (this.downMask & 2)) {
                    this.downMask ^= 2;
                    return pressedBit !== 0 ? RESOLVED_TRUE : RESOLVED_FALSE;
                }
                return RESOLVED_FALSE;
            }
        }
        return this.getMouseButtonDownSlow(button);
    }
    GetMouseButtonUp(button) {
        if (button === 1) {
            const w = boundInputState[1];
            if ((w & 0x20000000) !== 0 &&
                InputSingleton.isMouseButtonPressed === stockIsMouseButtonPressed &&
                globalInputScope.__godottsxTypedGodot === boundExpectedNamespace &&
                boundExpectedNamespace.callSingletonTypedMethod === boundExpectedStockSingleton) {
                const pressedBit = (w & 1) << 1;
                if (pressedBit !== (this.upMask & 2)) {
                    this.upMask ^= 2;
                    return pressedBit === 0 ? RESOLVED_TRUE : RESOLVED_FALSE;
                }
                return RESOLVED_FALSE;
            }
        }
        return this.getMouseButtonUpSlow(button);
    }
    GetMouseButton(button) {
        if (button === 1) {
            const w = boundInputState[1];
            if ((w & 0x20000000) !== 0 &&
                InputSingleton.isMouseButtonPressed === stockIsMouseButtonPressed &&
                globalInputScope.__godottsxTypedGodot === boundExpectedNamespace &&
                boundExpectedNamespace.callSingletonTypedMethod === boundExpectedStockSingleton) {
                return (w & 1) !== 0 ? RESOLVED_TRUE : RESOLVED_FALSE;
            }
        }
        if ((button | 0) === button && button >= 0 && button <= 30) {
            return this.sampleButtonPressedSlow(button) ? RESOLVED_TRUE : RESOLVED_FALSE;
        }
        return InputSingleton.isMouseButtonPressed(button) ? RESOLVED_TRUE : RESOLVED_FALSE;
    }
    getTouchCount() {
        return RESOLVED_ZERO;
    }
}
exports.GodotInputFacade = GodotInputFacade;
if (hasInitFastInput) {
    warmFastInputOnce();
}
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
        this.registeredFactories[name] = Object.defineProperty(((node, context) => new BehaviourClass(node, context)), "_jsbProto", { value: BehaviourClass.prototype });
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
    let cachedStartProp = "";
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
            _jsbExitClean: 0,
            _jsbDestroyClean: 0,
        };
        if (!hasFastSlot) {
            return rec;
        }
        const proto = getLifecyclePrototype(inst);
        if (proto !== null && proto === cachedProto) {
            if (cachedProtoKind === 2 &&
                inst[cachedStartProp] === cachedStartFn &&
                inst.Awake === undefined &&
                (cachedStartProp === "_ready" || inst._ready === undefined)) {
                return rec;
            }
            if (cachedProtoKind === 1 &&
                inst.Awake === undefined &&
                inst._ready === undefined &&
                inst.Start === undefined &&
                (inst._process === undefined || typeof inst._process !== "function") &&
                (inst.Update === undefined || typeof inst.Update !== "function") &&
                (inst._physics_process === undefined || typeof inst._physics_process !== "function") &&
                (inst._input === undefined || typeof inst._input !== "function")) {
                rec.hooklessReady = true;
                const noExit = (!("_exit_tree" in inst) || !hasLifecycleOwnProperty(inst, "_exit_tree")) &&
                    (!("OnExitTree" in inst) || !hasLifecycleOwnProperty(inst, "OnExitTree"));
                const noDestroy = !("OnDestroy" in inst) || !hasLifecycleOwnProperty(inst, "OnDestroy");
                if (noExit || noDestroy) {
                    flags[slotIdx] = (flags[slotIdx] & 67) | (noExit ? 4 : 0) | (noDestroy ? 8 : 0);
                }
                return rec;
            }
        }
        if (inst.Awake === undefined && inst._ready === undefined && inst.Start === undefined) {
            rec.hooklessReady = true;
            if ((inst._process === undefined || typeof inst._process !== "function") &&
                (inst.Update === undefined || typeof inst.Update !== "function") &&
                (inst._physics_process === undefined || typeof inst._physics_process !== "function") &&
                (inst._input === undefined || typeof inst._input !== "function") &&
                onHooklessProto !== undefined &&
                onHooklessProto(proto)) {
                cachedProto = proto;
                cachedProtoKind = 1;
                const noExit = (!("_exit_tree" in inst) || !hasLifecycleOwnProperty(inst, "_exit_tree")) &&
                    (!("OnExitTree" in inst) || !hasLifecycleOwnProperty(inst, "OnExitTree"));
                const noDestroy = !("OnDestroy" in inst) || !hasLifecycleOwnProperty(inst, "OnDestroy");
                if (noExit || noDestroy) {
                    flags[slotIdx] = (flags[slotIdx] & 67) | (noExit ? 4 : 0) | (noDestroy ? 8 : 0);
                }
            }
        }
        else if (proto !== null &&
            proto !== Object.prototype &&
            !hasLifecycleOwnProperty(inst, "Awake") &&
            !hasLifecycleOwnProperty(inst, "_ready") &&
            !hasLifecycleOwnProperty(inst, "Start")) {
            if (typeof proto._ready === "function" && proto.Awake === undefined) {
                cachedProto = proto;
                cachedProtoKind = 2;
                cachedStartProp = "_ready";
                cachedStartFn = proto._ready;
            }
            else if (typeof proto.Start === "function" &&
                proto.Awake === undefined &&
                proto._ready === undefined) {
                cachedProto = proto;
                cachedProtoKind = 2;
                cachedStartProp = "Start";
                cachedStartFn = proto.Start;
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
        if (typeof inst._process !== "function" &&
            typeof inst.Update !== "function" &&
            typeof inst._physics_process !== "function" &&
            typeof inst._input !== "function" &&
            this.registerHooklessProto !== undefined &&
            this.registerHooklessProto(Object.getPrototypeOf(inst))) {
            const noExit = !hasLifecycleOwnProperty(inst, "_exit_tree") && !hasLifecycleOwnProperty(inst, "OnExitTree");
            const noDestroy = !hasLifecycleOwnProperty(inst, "OnDestroy");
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
        if (instance.Awake === undefined) {
            let readyOp = undefined;
            if (typeof instance._ready === "function") {
                readyOp = instance._ready();
            }
            else if (instance._ready === undefined && typeof instance.Start === "function") {
                readyOp = instance.Start();
            }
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
        return afterLifecycle(instance.Awake(), () => {
            if (registered.destroying)
                return 7;
            const ready = instance._ready ?? instance.Start;
            return afterLifecycle(ready?.call(instance), () => {
                registered.started = true;
                this.recordHooklessFlags(registered);
                return 1;
            });
        });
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
            if (typeof instance._process === "function") {
                const op = instance._process(delta);
                return op === undefined ? 2 : op;
            }
            if (instance._process === undefined && typeof instance.Update === "function") {
                const op = instance.Update(delta);
                return op === undefined ? 2 : op;
            }
            return 7;
        }
        if (methodId === 3) {
            if (typeof instance._physics_process !== "function") {
                return 7;
            }
            const op = instance._physics_process(delta);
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
            let op = undefined;
            if (typeof instance._exit_tree === "function") {
                op = instance._exit_tree();
            }
            else if (instance._exit_tree === undefined && typeof instance.OnExitTree === "function") {
                op = instance.OnExitTree();
            }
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
            const cleanup = registered.instance.OnDestroy?.();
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
            const update = instance?._process ?? instance?.Update;
            if (typeof update !== "function")
                return { status: "missing_instance", handle };
            return afterLifecycle(update.call(instance, Number(args[0] ?? 0)), () => ({ status: "updated", handle }));
        }
        if (methodId === 3) {
            if (!instance || typeof instance._physics_process !== "function") {
                return { status: "missing_instance", handle };
            }
            return afterLifecycle(instance._physics_process(Number(args[0] ?? 0)), () => ({ status: "physics_updated", handle }));
        }
        if (methodId === 4) {
            if (!instance || typeof instance._input !== "function") {
                return { status: "missing_instance", handle };
            }
            return afterLifecycle(instance._input(args[0]), () => ({ status: "input_dispatched", handle }));
        }
        if (methodId === 5) {
            if (!registered || !instance) {
                return { status: "missing_instance", handle };
            }
            registered.timers.suspend();
            const exit = instance._exit_tree ?? instance.OnExitTree;
            return afterLifecycle(exit?.call(instance), () => ({ status: "exited_tree", handle }));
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
            const result = registered.instance.OnReload?.();
            if (result != null && typeof result.then === "function") {
                void Promise.resolve(result).catch(() => { });
                return { ok: false, errorCode: "ts_reload_hook_must_be_synchronous", handle };
            }
        }
        return { ok: true };
    }
    getInstance(handle) {
        this.syncSlotsToInstances();
        this.disableFastSlots();
        return this.instances.get(handle)?.instance;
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
        return this.startRegisteredBehaviour(handle, registered, false);
    }
    startRegisteredBehaviour(handle, registered, preferReadyHook = true) {
        if (registered.started ||
            (registered.slotIdx !== undefined &&
                this.slotFlags !== undefined &&
                registered.slotIdx < this.slotFlags.length &&
                (this.slotFlags[registered.slotIdx] & 64) !== 0)) {
            registered.started = true;
            return { status: "already_started", handle };
        }
        const instance = registered.instance;
        return afterLifecycle(instance.Awake?.(), () => {
            if (registered.destroying)
                return { status: "missing_instance", handle };
            const ready = preferReadyHook ? instance._ready ?? instance.Start : instance.Start;
            return afterLifecycle(ready?.call(instance), () => {
                registered.started = true;
                return { status: "started", handle };
            });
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
        if (!instance || typeof instance.Update !== "function") {
            return { status: "missing_instance", handle };
        }
        const delta = typeof payload.delta === "number" ? payload.delta : undefined;
        await instance.Update(delta);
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
            const cleanup = registered.instance.OnDestroy?.();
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
    async triggerEnter(event) {
        const payload = event.payload ?? {};
        const handle = String(payload.handle ?? "");
        this.syncSlotsToInstances();
        const instance = this.instances.get(handle)?.instance;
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
