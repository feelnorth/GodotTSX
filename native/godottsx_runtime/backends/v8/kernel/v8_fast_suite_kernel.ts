declare const __godottsxConsoleEntries: unknown;
declare const __godottsxNativeBehaviourHost: unknown;
declare const __godottsxNativeDispatchTypedLifecycle: unknown;
declare const __godottsxNativeRegisterInstance: unknown;
declare const __godottsxNativeUnregisterInstance: unknown;
declare const __godottsxNativeUnregisterInstanceByHandle: unknown;
declare const __godottsxNativeDebugState: unknown;

interface FastBehaviourTimers {
  _jsbAct: boolean;
  _jsbPend: Set<unknown> | undefined;
  _jsbSlot: number;
  suspend(): void;
  resume(): void;
}

type FastTimersCtor = new (cfg: object, active: boolean, slotIdx: number) => FastBehaviourTimers;
type FastObjRefCtor = new (ownerWrapper: unknown, trustedSym: symbol) => unknown;
type BehaviourFactory = ((mb: unknown, timers: FastBehaviourTimers) => BehaviourInstance) & {
  _jsbProto?: object | null;
};

interface BehaviourInstance {
  Awake?: () => unknown;
  _ready?: () => unknown;
  Start?: () => unknown;
  _process?: (delta: number) => unknown;
  Update?: (delta: number) => unknown;
  _physics_process?: (delta: number) => unknown;
  _input?: (event: unknown) => unknown;
  _exit_tree?: () => unknown;
  OnExitTree?: () => unknown;
  OnDestroy?: () => unknown;
  [key: string]: unknown;
}

interface FastSlotRecord {
  instance: BehaviourInstance;
  timers: FastBehaviourTimers;
  started: boolean;
  destroying: boolean;
  slotIdx: number;
  hooklessReady: boolean;
  inMap: boolean;
  _jsbUpdClean: number;
  _jsbPhysClean?: number;
  _jsbExitClean: number;
  _jsbDestroyClean: number;
}

interface FastHostMeta {
  hostPrototype: object;
  instances: Map<string, FastSlotRecord>;
  lifecycleFunctionPrototype: object;
  stockLifecycleCall: Function;
  lifecycleMapPrototype: object;
  stockLifecycleMapGet: Function;
  stockLifecycleMapHas: Function;
  stockLifecycleMapSet: Function;
  stockLifecycleMapDelete: Function;
  stockTypedLifecycle: Function;
  stockNativeTypedLifecycle: Function;
  stockRegisterTypedInstance: Function;
  stockResumeTypedInstance: Function;
  stockUnregisterTypedInstance: Function;
  stockUnregisterNativeTypedInstance: Function;
  registerVerified: (
    handle: string,
    className: string,
    ownerWrapper: unknown,
    slotIdx: number,
    knownFactory?: BehaviourFactory,
  ) => number;
  dispatchVerified: (handle: string, methodId: number, delta: number, slotIdx: number) => unknown;
  unregisterVerified: (handle: string, slotIdx: number) => unknown;
  objectRefCtor?: FastObjRefCtor;
  timersCtor?: FastTimersCtor;
  timerHostConfig?: object;
  trustedNativeRef?: symbol;
  fastTimersV1?: boolean;
  bindSlotFlags?: (
    flags: Uint8Array,
    onProto: (proto: object | null) => boolean,
    handles: Array<string | undefined>,
    ctrl: Uint32Array | null,
  ) => Array<FastSlotRecord | undefined>;
  updateSlotFlags?: (flags: Uint8Array) => void;
}

interface BoundHostObject {
  instances: Map<string, FastSlotRecord>;
  factories: Record<string, BehaviourFactory>;
  dispatchTypedLifecycle: Function;
  dispatchNativeTypedLifecycle: Function;
  registerTypedInstance: Function;
  resumeTypedInstance: Function;
  unregisterTypedInstance: Function;
  unregisterNativeTypedInstance: Function;
  __godottsxNativeBehaviourContext?: { __jsbWarm?: (resetFn: () => void) => void };
}

interface ClassDispatchEntry {
  readonly classSlot: number;
  className: string;
  factory: BehaviourFactory | null;
  proto: object;
  isHookless: boolean;
  hooklessEpoch: number;
  updEpoch: number;
  updMode: number;
  updFn: Function | null;
  physEpoch: number;
  physFn: Function | null;
  exitEpoch: number;
  exitMode: number;
  exitFn: Function | null;
  startEpoch: number;
  startMode: number;
  startFn: Function | null;
  startProtoMask: number;
  startHooksPlain: boolean;
  startProcVal: unknown;
  startUpdVal: unknown;
  startPhysVal: unknown;
  startExitTreeVal: unknown;
  startOnExitVal: unknown;
  startDestroyVal: unknown;
  destroyEpoch: number;
  destroyMode: number;
  destroyFn: Function | undefined;
  specHooklessReg: ((
    handle: string,
    className: string,
    ownerWrapper: unknown,
    sourcePath: string,
    verifiedFactories: Record<string, BehaviourFactory>,
  ) => unknown) | null;
  specHotUpd: (() => unknown) | null;
  specHotPhys: (() => unknown) | null;
  specHotExit: (() => unknown) | null;
  specStart: ((inst: BehaviourInstance, srec: FastSlotRecord, postEpoch: number) => unknown) | null;
  specDestroy: ((inst: BehaviourInstance) => unknown) | null;
}

type ExportedClassSpec = [
  string,
  number,
  boolean,
  Function | null,
  Function | null,
  Function | null,
  Function | null,
];

type ConsoleEntryFactoryFallback = (
  level: string,
  message: string,
  values: Array<string | undefined>,
  timestamp: number,
) => unknown;

(function createV8FastSuite(
  root: Record<string, unknown>,
  canonicalDispatch: Function | null,
  canonicalRegister: Function | null,
  canonicalUnregister: Function | null,
  canonicalUnregisterByHandle: Function | null,
  epochArr: Uint32Array | null,
  boundJson: { stringify?: (v: unknown) => string | undefined } | null,
  boundStringify: ((v: unknown) => string | undefined) | null,
  consoleGetValsInit: ((item: object) => unknown[] | null) | null,
  slotFlagsInit: Uint8Array | null,
  slotCtrl: Uint32Array | null,
  deltaArr: Float64Array | null,
  isPlainProto: ((obj: unknown) => boolean) | null,
  shippingNoDebugState?: boolean,
) {
  "use strict";

  const dbgEnabled = !shippingNoDebugState;
  const NO_SLOT = -1;
  const MAX_HOOKLESS_PROTOS = 64;
  const MAX_CLASSES = 256;

  const getProto = Object.getPrototypeOf;
  const hasOwn: (obj: object, key: PropertyKey) => boolean = (
    Object as unknown as { hasOwn: (obj: object, key: PropertyKey) => boolean }
  ).hasOwn;
  const getOwnDesc = Object.getOwnPropertyDescriptor;
  const numIsFinite = Number.isFinite;
  const emptyObj: Record<string, unknown> = {};
  const emptyArr: unknown[] & { __godottsxBackendTypedObjectRef?: unknown; toJSON?: unknown } = [];
  const objProto = getProto(emptyObj) as Record<string, unknown>;
  const arrProto = getProto(emptyArr) as Record<PropertyKey, unknown>;
  const globalProto = getProto(root) as Record<string, unknown> | null;
  const globalProtoValid =
    globalProto !== null && (globalProto === objProto || getProto(globalProto) === objProto);

  const FastProtoProbe = function FastProtoProbe() {} as unknown as {
    new (): Record<string, unknown>;
    prototype: object;
  };
  if (globalProtoValid && globalProto !== objProto) {
    FastProtoProbe.prototype = globalProto!;
  }
  const protoProbe: Record<string, unknown> | null = globalProtoValid
    ? globalProto === objProto
      ? emptyObj
      : new FastProtoProbe()
    : null;

  const promiseProto = Promise.prototype as unknown as { then: unknown };
  const origPromiseThen = promiseProto.then;
  const strFromCharCode = String.fromCharCode;
  const drainBox: [unknown, string] = [null, ""];

  let slotFlags: Uint8Array | null = slotFlagsInit;
  let slotCapacity = slotFlags !== null ? slotFlags.length : 256;
  const slotHandles: Array<string | undefined> = new Array(slotCapacity);
  const slotSourcePaths: Array<string | undefined> = new Array(slotCapacity);
  let slotClassIds = new Int32Array(slotCapacity);
  slotClassIds.fill(-1);

  const EV_UPD = "godot.behaviour.update";
  const EV_PHYS = "godot.behaviour.physics_update";
  const EV_EXIT = "godot.behaviour.dispose";
  const EV_TYPES = [
    "",
    "godot.behaviour.start",
    EV_UPD,
    EV_PHYS,
    "godot.behaviour.input",
    EV_EXIT,
    "godot.behaviour.enter_tree",
  ];

  let slotRecords: Array<FastSlotRecord | undefined> | null = null;
  let hostUpdateSlotFlags: ((flags: Uint8Array) => void) | null = null;
  const hooklessProtos: Array<Record<string, unknown>> = [];
  let hooklessProto0: Record<string, unknown> | null = null;
  let consoleGetVals: ((item: object) => unknown[] | null) | null =
    typeof consoleGetValsInit === "function" ? consoleGetValsInit : null;

  const pooledBp: unknown[] = [];
  const pooledState = {
    schemaVersion: "godottsx-debug-probe-state-v1",
    eventType: "",
    sourcePath: "",
    handle: "",
    breakpoints: pooledBp,
  };

  let boundHost: BoundHostObject | null = null;
  let hostProto: Record<string, unknown> | null = null;
  let boundInstances: Map<string, FastSlotRecord> | null = null;
  let fnProto: object | null = null;
  let stockCall: Function | null = null;
  let mapProto: object | null = null;
  let stockMapGet: Function | null = null;
  let stockMapHas: Function | null = null;
  let stockMapSet: Function | null = null;
  let stockMapDelete: Function | null = null;
  let stockTypedLifecycle: Function | null = null;
  let stockNativeTypedLifecycle: Function | null = null;
  let stockRegisterTyped: Function | null = null;
  let stockResumeTyped: Function | null = null;
  let stockUnregisterTyped: Function | null = null;
  let stockUnregisterNative: Function | null = null;
  let regVer: FastHostMeta["registerVerified"] | null = null;
  let dispVer: FastHostMeta["dispatchVerified"] | null = null;
  let unregVer: FastHostMeta["unregisterVerified"] | null = null;
  let boundObjRefCtor: FastObjRefCtor | null = null;
  let boundTimersCtor: FastTimersCtor | null = null;
  let boundTimerCfg: object | null = null;
  let trustedRefSym: symbol | null = null;
  let hasFastTimers = false;

  let maxActiveSlotBound = 0;
  let verifiedConsoleArr: (unknown[] & { toJSON?: unknown }) | null = null;
  let consoleProtoEpoch = 0;
  let lexCleanEpoch = 0;
  let dispatchGuardsEpoch = 0;
  let destroyGuardsEpoch = 0;
  let hooklessEpoch = 0;
  let registerGuardsEpoch = 0;
  let registerGuardsFactories: Record<string, BehaviourFactory> | null = null;

  let regCls0 = "";
  let regFac0: BehaviourFactory | null = null;
  let regCls1 = "";
  let regFac1: BehaviourFactory | null = null;
  let regCls2 = "";
  let regFac2: BehaviourFactory | null = null;
  let regCls3 = "";
  let regFac3: BehaviourFactory | null = null;
  let nextRegMru = 0;
  const verifiedRegFactoryMap = new Map<string, BehaviourFactory>();

  const classEntries: ClassDispatchEntry[] = [];
  const classSpecUpdFns: Array<(() => unknown) | null> = [];
  const classSpecPhysFns: Array<(() => unknown) | null> = [];
  const classSpecExitFns: Array<(() => unknown) | null> = [];
  const classByName = new Map<string, ClassDispatchEntry>();
  const classByProto = new Map<object, ClassDispatchEntry>();
  let mruClsName0 = "";
  let mruClsEntry0: ClassDispatchEntry | null = null;
  let mruClsName1 = "";
  let mruClsEntry1: ClassDispatchEntry | null = null;

  let defTierState = 0;
  let dsWarmArmed = 0;
  let dsWarmIters = 0;

  const UNPLAIN_HOOK = Symbol();
  const NO_HOT_START = {};
  const RESOLVED_UNDEF = Promise.resolve(undefined);

  function slotsEnabled(): boolean {
    return slotFlags !== null && (slotCtrl === null || slotCtrl[0] === 0);
  }

  function hasDeferredDestroys(): boolean {
    return slotCtrl !== null && slotCtrl[3] !== 0;
  }

  function growSlotFlags(nextFlags: Uint8Array): void {
    slotFlags = nextFlags;
    const nextCap = nextFlags.length;
    if (nextCap > slotClassIds.length) {
      const nextIds = new Int32Array(nextCap);
      nextIds.fill(-1);
      nextIds.set(slotClassIds);
      slotClassIds = nextIds;
    }
    slotCapacity = nextCap;
    if (hostUpdateSlotFlags !== null) {
      hostUpdateSlotFlags(nextFlags);
    }
  }

  function makeFastSlotRec(inst: BehaviourInstance, timers: FastBehaviourTimers, slotIdx: number): FastSlotRecord {
    return {
      instance: inst,
      timers,
      started: false,
      destroying: false,
      slotIdx,
      hooklessReady: false,
      inMap: false,
      _jsbUpdClean: 0,
      _jsbPhysClean: 0,
      _jsbExitClean: 0,
      _jsbDestroyClean: 0,
    };
  }

  function protoDataOrUndef(p: object | null, k: string): unknown {
    let c: object | null = p;
    while (c !== null) {
      const d = getOwnDesc(c, k);
      if (d !== undefined) return "value" in d ? d.value : UNPLAIN_HOOK;
      c = getProto(c);
    }
    return undefined;
  }

  function clearHotProtoCaches(): void {
    maxActiveSlotBound = 0;
    defTierState = 0;
    dsWarmArmed = 0;
    dsWarmIters = 0;
    classEntries.length = 0;
    classSpecUpdFns.length = 0;
    classSpecPhysFns.length = 0;
    classSpecExitFns.length = 0;
    classByName.clear();
    classByProto.clear();
    mruClsName0 = "";
    mruClsEntry0 = null;
    mruClsName1 = "";
    mruClsEntry1 = null;
    slotClassIds.fill(-1);
  }

  function rememberClassMru(name: string, entry: ClassDispatchEntry): void {
    if (mruClsName0 === name) {
      mruClsEntry0 = entry;
      return;
    }
    mruClsName1 = mruClsName0;
    mruClsEntry1 = mruClsEntry0;
    mruClsName0 = name;
    mruClsEntry0 = entry;
  }

  function findClassByNameFast(name: string): ClassDispatchEntry | undefined {
    if (name === mruClsName0 && mruClsEntry0 !== null) return mruClsEntry0;
    if (name === mruClsName1 && mruClsEntry1 !== null) return mruClsEntry1;
    const found = classByName.get(name);
    if (found !== undefined) {
      rememberClassMru(name, found);
    }
    return found;
  }

  function ownEq(obj: object, key: string, expected: unknown): boolean {
    return hasOwn(obj, key) && (obj as Record<string, unknown>)[key] === expected;
  }

  function bindConsoleGetVals(fn: unknown): void {
    consoleGetVals = typeof fn === "function" ? (fn as (item: object) => unknown[] | null) : null;
  }

  function onHooklessProto(proto: object | null): boolean {
    if (proto === null || typeof proto !== "object") return false;
    if (proto === hooklessProto0) return true;
    for (let i = 0; i < hooklessProtos.length; i += 1) {
      if (hooklessProtos[i] === proto) return true;
    }
    if (hooklessProtos.length >= MAX_HOOKLESS_PROTOS) return false;
    if (typeof isPlainProto !== "function" || !isPlainProto(proto)) return false;
    if ("_exit_tree" in proto || "OnExitTree" in proto || "OnDestroy" in proto) return false;
    const recProto = proto as Record<string, unknown>;
    if (hooklessProtos.length === 0) hooklessProto0 = recProto;
    hooklessProtos.push(recProto);
    if (slotCtrl !== null) slotCtrl[1] = hooklessProtos.length;
    hooklessEpoch = 0;
    return true;
  }

  function flushPendingDbg(dbgPacked: number): void {
    if (!dbgEnabled || dbgPacked === 0) return;
    const ds = (dbgPacked & 0xffff) - 1;
    const dm = dbgPacked >>> 16;
    const dh = slotHandles[ds];
    if (dh !== undefined) {
      pooledState.eventType = EV_TYPES[dm] || "";
      pooledState.sourcePath = slotSourcePaths[ds] || "";
      pooledState.handle = dh;
      if (pooledBp.length !== 0) pooledBp.length = 0;
      if (
        protoProbe !== null
          ? typeof __godottsxNativeDebugState !== "object" ||
            __godottsxNativeDebugState !== pooledState ||
            protoProbe.__godottsxNativeDebugState !== undefined
          : root.__godottsxNativeDebugState !== pooledState || !hasOwn(root, "__godottsxNativeDebugState")
      ) {
        root.__godottsxNativeDebugState = pooledState;
      }
    }
  }

  function flushPendingCtrlDbg(): void {
    if (slotCtrl !== null && slotCtrl[4] !== 0) {
      const dbgPacked = slotCtrl[4];
      slotCtrl[4] = 0;
      flushPendingDbg(dbgPacked);
    }
  }

  function flushDeferred(dbgPacked?: number): void {
    if (defTierState === 0) {
      defTierState = 1;
      let fb = 0;
      for (let fi = 0; fi < 64; fi += 1) {
        fb = (fb + fi) | 0;
      }
      if (fb === 0x7fffffff) return;
    }
    if (dbgPacked !== undefined && dbgPacked !== 0) {
      flushPendingDbg(dbgPacked);
    }
    flushPendingCtrlDbg();
    if (slotCtrl !== null && slotCtrl[3] !== 0) {
      const n = slotCtrl[3];
      slotCtrl[3] = 0;
      for (let i = 0; i < n; i += 1) {
        const s = slotCtrl[8 + i];
        const h = slotHandles[s];
        const sr = slotRecords !== null ? slotRecords[s] : undefined;
        slotHandles[s] = undefined;
        slotSourcePaths[s] = undefined;
        if (s < slotClassIds.length) slotClassIds[s] = -1;
        if (slotRecords !== null) slotRecords[s] = undefined;
        if (slotFlags !== null && s < slotFlags.length) slotFlags[s] = 2;
        if (h !== undefined && boundInstances !== null && (sr === undefined || sr.inMap === true)) {
          boundInstances.delete(h);
        }
      }
      while (maxActiveSlotBound > 0 && slotHandles[maxActiveSlotBound - 1] === undefined) {
        maxActiveSlotBound -= 1;
      }
    }
  }

  function syncFastSlotsToBoundInstances(): void {
    if (hasDeferredDestroys()) flushDeferred();
    if (slotRecords === null || boundInstances === null) return;
    const lim = maxActiveSlotBound > slotCapacity ? slotCapacity : maxActiveSlotBound;
    for (let i = 0; i < lim; i += 1) {
      const sr = slotRecords[i];
      if (sr !== undefined && sr.inMap !== true && !sr.destroying) {
        const h = slotHandles[i];
        if (h !== undefined) {
          sr.inMap = true;
          boundInstances.set(h, sr);
        }
      }
    }
  }

  function isRootOwnDataOrMissing(k: string): boolean {
    const d = getOwnDesc(root, k);
    return d === undefined || "value" in d;
  }

  function verifyLexCleanOnce(cur: number): boolean {
    if (cur === 0) return false;
    try {
      if (
        isRootOwnDataOrMissing("globalThis") &&
        isRootOwnDataOrMissing("JSON") &&
        isRootOwnDataOrMissing("__godottsxConsoleEntries") &&
        isRootOwnDataOrMissing("__godottsxNativeBehaviourHost") &&
        isRootOwnDataOrMissing("__godottsxNativeDispatchTypedLifecycle") &&
        isRootOwnDataOrMissing("__godottsxNativeRegisterInstance") &&
        isRootOwnDataOrMissing("__godottsxNativeUnregisterInstance") &&
        isRootOwnDataOrMissing("__godottsxNativeUnregisterInstanceByHandle") &&
        (!dbgEnabled || isRootOwnDataOrMissing("__godottsxNativeDebugState")) &&
        typeof globalThis === "object" &&
        (globalThis as unknown) === root &&
        typeof JSON === "object" &&
        JSON === root.JSON &&
        typeof __godottsxConsoleEntries === "object" &&
        __godottsxConsoleEntries === root.__godottsxConsoleEntries &&
        typeof __godottsxNativeBehaviourHost === "object" &&
        __godottsxNativeBehaviourHost === root.__godottsxNativeBehaviourHost &&
        typeof __godottsxNativeDispatchTypedLifecycle === "function" &&
        __godottsxNativeDispatchTypedLifecycle === root.__godottsxNativeDispatchTypedLifecycle &&
        (typeof __godottsxNativeRegisterInstance === "undefined"
          ? root.__godottsxNativeRegisterInstance === undefined
          : __godottsxNativeRegisterInstance === root.__godottsxNativeRegisterInstance) &&
        (typeof __godottsxNativeUnregisterInstance === "undefined"
          ? root.__godottsxNativeUnregisterInstance === undefined
          : __godottsxNativeUnregisterInstance === root.__godottsxNativeUnregisterInstance) &&
        (typeof __godottsxNativeUnregisterInstanceByHandle === "undefined"
          ? root.__godottsxNativeUnregisterInstanceByHandle === undefined
          : __godottsxNativeUnregisterInstanceByHandle === root.__godottsxNativeUnregisterInstanceByHandle) &&
        (!dbgEnabled ||
          (typeof __godottsxNativeDebugState === "undefined"
            ? root.__godottsxNativeDebugState === undefined
            : __godottsxNativeDebugState === root.__godottsxNativeDebugState))
      ) {
        lexCleanEpoch = cur;
        return true;
      }
    } catch {}
    lexCleanEpoch = 0;
    return false;
  }

  function verifyConsoleProtosOnce(cur: number): boolean {
    if (
      !globalProtoValid ||
      protoProbe === null ||
      boundJson === null ||
      globalProto === null ||
      getProto(root) !== globalProto ||
      (globalProto !== objProto && getProto(globalProto) !== objProto) ||
      getProto(objProto) !== null ||
      getProto(arrProto) !== objProto ||
      getProto(boundJson) !== objProto ||
      !hasOwn(root, "globalThis") ||
      !hasOwn(root, "JSON") ||
      !hasOwn(boundJson, "stringify") ||
      !hasOwn(root, "__godottsxConsoleEntries") ||
      "globalThis" in globalProto ||
      "JSON" in globalProto ||
      "stringify" in objProto ||
      "__godottsxConsoleEntries" in globalProto ||
      "toJSON" in objProto ||
      "toJSON" in arrProto
    ) {
      consoleProtoEpoch = 0;
      return false;
    }
    for (const _k in emptyObj) {
      consoleProtoEpoch = 0;
      return false;
    }
    consoleProtoEpoch = cur;
    return true;
  }

  function hotConsoleEmptyOk(cur: number): boolean {
    return (
      cur !== 0 &&
      epochArr !== null &&
      epochArr[0] === cur &&
      epochArr[2] === cur &&
      consoleProtoEpoch === cur &&
      (lexCleanEpoch === cur || verifyLexCleanOnce(cur)) &&
      protoProbe !== null &&
      verifiedConsoleArr !== null &&
      boundJson !== null &&
      typeof globalThis === "object" &&
      (globalThis as unknown) === root &&
      protoProbe.globalThis === undefined &&
      typeof JSON === "object" &&
      (JSON as unknown) === boundJson &&
      protoProbe.JSON === undefined &&
      boundJson.stringify === boundStringify &&
      emptyObj.stringify === undefined &&
      typeof __godottsxConsoleEntries === "object" &&
      __godottsxConsoleEntries === verifiedConsoleArr &&
      protoProbe.__godottsxConsoleEntries === undefined &&
      verifiedConsoleArr.toJSON === undefined &&
      verifiedConsoleArr.length === 0
    );
  }

  function bindConsoleArray(arr: unknown[] & { toJSON?: unknown }): null {
    if (verifiedConsoleArr !== arr) {
      verifiedConsoleArr = arr;
    }
    return null;
  }

  const NO_VAL2 = Symbol();
  const jsRingLv = new Array<string | undefined>(200);
  const jsRingMsg = new Array<string | null | undefined>(200);
  const jsRingTs = new Float64Array(200);
  const jsRingVals = new Array<string | Array<string | null> | null | undefined>(200);
  const jsRingVal2 = new Array<string | null | symbol>(200);
  jsRingVal2.fill(NO_VAL2);
  let jsRingHead = 0;
  let jsRingCount = 0;

  const tmpLv = new Array<string | undefined>(8);
  const tmpMsg = new Array<string | undefined>(8);
  const tmpTs = new Float64Array(8);
  const tmpVals = new Array<string | Array<string | null> | null | undefined>(8);
  const tmpVal2 = new Array<string | null | symbol>(8);
  tmpVal2.fill(NO_VAL2);

  function bufferVerifiedConsoleNonEmpty(ce: unknown[], len: number): boolean {
    if (len > 8 || consoleGetVals === null) {
      return false;
    }
    for (let i = 0; i < len; i += 1) {
      if (!hasOwn(ce, i)) return false;
      const item = ce[i] as Record<string, unknown> | null;
      if (item === null || typeof item !== "object") return false;
      const trustedVals = consoleGetVals(item);
      if (
        trustedVals === null ||
        getProto(item) !== objProto ||
        item.toJSON !== undefined ||
        emptyObj.toJSON !== undefined
      ) {
        return false;
      }
      const lv = item.level;
      const msg = item.message;
      const vals = item.values as unknown[] & { toJSON?: unknown };
      const ts = item.timestamp;
      if (
        typeof lv !== "string" ||
        typeof msg !== "string" ||
        typeof ts !== "number" ||
        !numIsFinite(ts) ||
        lv.length > 65535 ||
        msg.length > 65535 ||
        vals !== trustedVals ||
        getProto(vals) !== arrProto ||
        vals.toJSON !== undefined ||
        emptyArr.toJSON !== undefined
      ) {
        return false;
      }
      const vlen = vals.length;
      if (vlen > 8) return false;
      let snap: string | Array<string | null> | null = null;
      let snap2: string | null | symbol = NO_VAL2;
      if (vlen === 1) {
        if (hasOwn(vals, 0)) {
          const e0 = vals[0];
          if (typeof e0 === "string") {
            if (e0.length > 65534) return false;
            snap = e0;
          } else if (e0 === undefined || e0 === null) {
            snap = null;
          } else {
            return false;
          }
        } else {
          if (0 in arrProto) return false;
          snap = null;
        }
      } else if (vlen === 2) {
        if (hasOwn(vals, 0)) {
          const e0 = vals[0];
          if (typeof e0 === "string") {
            if (e0.length > 65534) return false;
            snap = e0;
          } else if (e0 === undefined || e0 === null) {
            snap = null;
          } else {
            return false;
          }
        } else {
          if (0 in arrProto) return false;
          snap = null;
        }
        if (hasOwn(vals, 1)) {
          const e1 = vals[1];
          if (typeof e1 === "string") {
            if (e1.length > 65534) return false;
            snap2 = e1;
          } else if (e1 === undefined || e1 === null) {
            snap2 = null;
          } else {
            return false;
          }
        } else {
          if (1 in arrProto) return false;
          snap2 = null;
        }
      } else {
        const arrSnap = new Array<string | null>(vlen);
        for (let j = 0; j < vlen; j += 1) {
          if (hasOwn(vals, j)) {
            const elem = vals[j];
            if (typeof elem === "string") {
              if (elem.length > 65534) return false;
              arrSnap[j] = elem;
            } else if (elem === undefined || elem === null) {
              arrSnap[j] = null;
            } else {
              return false;
            }
          } else {
            if (j in arrProto) return false;
            arrSnap[j] = null;
          }
        }
        snap = arrSnap;
      }
      tmpLv[i] = lv;
      tmpMsg[i] = msg;
      tmpTs[i] = ts;
      tmpVals[i] = snap;
      tmpVal2[i] = snap2;
    }
    ce.length = 0;
    if (ce.length !== 0) {
      for (let i = 0; i < len; i += 1) {
        tmpLv[i] = undefined;
        tmpMsg[i] = undefined;
        tmpVals[i] = undefined;
        tmpVal2[i] = NO_VAL2;
      }
      return false;
    }
    for (let i = 0; i < len; i += 1) {
      let dst = 0;
      if (jsRingCount < 200) {
        dst = (jsRingHead + jsRingCount) % 200;
        jsRingCount += 1;
      } else {
        dst = jsRingHead;
        jsRingHead = (jsRingHead + 1) % 200;
      }
      jsRingLv[dst] = tmpLv[i];
      jsRingMsg[dst] = tmpMsg[i]!;
      jsRingTs[dst] = tmpTs[i];
      jsRingVals[dst] = tmpVals[i];
      jsRingVal2[dst] = tmpVal2[i];
      tmpLv[i] = undefined;
      tmpMsg[i] = undefined;
      tmpVals[i] = undefined;
      tmpVal2[i] = NO_VAL2;
    }
    if (epochArr !== null) epochArr[6] = jsRingCount;
    return true;
  }

  function flushJsConsoleRingChunk(): string | null {
    if (jsRingCount === 0) {
      if (epochArr !== null) epochArr[6] = 0;
      return null;
    }
    const n = jsRingCount > 8 ? 8 : jsRingCount;
    let packed = strFromCharCode(n);
    for (let i = 0; i < n; i += 1) {
      const idx = (jsRingHead + i) % 200;
      const lv = jsRingLv[idx]!;
      const rawMsg = jsRingMsg[idx];
      const tsStr = "" + jsRingTs[idx];
      const sv = jsRingVals[idx];
      const sv2 = jsRingVal2[idx];
      const msg =
        rawMsg !== null && rawMsg !== undefined
          ? rawMsg
          : (typeof sv === "string" ? sv : "") + " " + (typeof sv2 === "string" ? sv2 : "");
      jsRingLv[idx] = undefined;
      jsRingMsg[idx] = undefined;
      jsRingVals[idx] = undefined;
      jsRingVal2[idx] = NO_VAL2;
      if (sv2 !== NO_VAL2) {
        packed +=
          strFromCharCode(lv.length) +
          lv +
          strFromCharCode(msg.length) +
          msg +
          strFromCharCode(tsStr.length) +
          tsStr +
          "\u0002" +
          (typeof sv === "string" ? strFromCharCode(sv.length + 1) + sv : "\u0000") +
          (typeof sv2 === "string" ? strFromCharCode(sv2.length + 1) + sv2 : "\u0000");
      } else if (typeof sv === "string") {
        packed +=
          strFromCharCode(lv.length) +
          lv +
          strFromCharCode(msg.length) +
          msg +
          strFromCharCode(tsStr.length) +
          tsStr +
          "\u0001" +
          strFromCharCode(sv.length + 1) +
          sv;
      } else if (sv === null || sv === undefined) {
        packed +=
          strFromCharCode(lv.length) +
          lv +
          strFromCharCode(msg.length) +
          msg +
          strFromCharCode(tsStr.length) +
          tsStr +
          "\u0001\u0000";
      } else {
        const vlen = sv.length;
        packed +=
          strFromCharCode(lv.length) +
          lv +
          strFromCharCode(msg.length) +
          msg +
          strFromCharCode(tsStr.length) +
          tsStr +
          strFromCharCode(vlen);
        for (let j = 0; j < vlen; j += 1) {
          const elem = sv[j];
          if (typeof elem === "string") {
            packed += strFromCharCode(elem.length + 1) + elem;
          } else {
            packed += "\u0000";
          }
        }
      }
    }
    jsRingHead = (jsRingHead + n) % 200;
    jsRingCount -= n;
    if (epochArr !== null) epochArr[6] = jsRingCount;
    return packed;
  }

  function drainVerifiedConsoleNonEmpty(ce: unknown[], len: number): [unknown, string] | undefined {
    if (len > 8 || consoleGetVals === null) {
      return undefined;
    }
    let packed = strFromCharCode(len);
    for (let i = 0; i < len; i += 1) {
      if (!hasOwn(ce, i)) return undefined;
      const item = ce[i] as Record<string, unknown> | null;
      if (item === null || typeof item !== "object") return undefined;
      const trustedVals = consoleGetVals(item);
      if (
        trustedVals === null ||
        getProto(item) !== objProto ||
        item.toJSON !== undefined ||
        emptyObj.toJSON !== undefined
      ) {
        return undefined;
      }
      const lv = item.level;
      const msg = item.message;
      const vals = item.values as unknown[] & { toJSON?: unknown };
      const ts = item.timestamp;
      if (
        typeof lv !== "string" ||
        typeof msg !== "string" ||
        typeof ts !== "number" ||
        !numIsFinite(ts) ||
        lv.length > 65535 ||
        msg.length > 65535 ||
        vals !== trustedVals ||
        getProto(vals) !== arrProto ||
        vals.toJSON !== undefined ||
        emptyArr.toJSON !== undefined
      ) {
        return undefined;
      }
      const vlen = vals.length;
      if (vlen > 8) return undefined;
      const tsStr = "" + ts;
      packed +=
        strFromCharCode(lv.length) +
        lv +
        strFromCharCode(msg.length) +
        msg +
        strFromCharCode(tsStr.length) +
        tsStr +
        strFromCharCode(vlen);
      for (let j = 0; j < vlen; j += 1) {
        if (hasOwn(vals, j)) {
          const elem = vals[j];
          if (typeof elem === "string") {
            if (elem.length > 65534) return undefined;
            packed += strFromCharCode(elem.length + 1) + elem;
          } else if (elem === undefined || elem === null) {
            packed += "\u0000";
          } else {
            return undefined;
          }
        } else {
          if (j in arrProto) return undefined;
          packed += "\u0000";
        }
      }
    }
    ce.length = 0;
    if (ce.length !== 0) return undefined;
    drainBox[0] = ce;
    drainBox[1] = packed;
    return drainBox;
  }

  let directBufferedInTurn = 0;

  function fastFmtObj(v: unknown): string | undefined {
    try {
      return boundStringify!(v);
    } catch {
      return String(v);
    }
  }

  function fastFmtVal(v: unknown): string | undefined {
    if (typeof v === "string") return v;
    if (typeof v === "number") return numIsFinite(v) ? "" + v : "null";
    if (typeof v === "boolean") return v ? "true" : "false";
    if (v === null) return "null";
    if (v === undefined) return undefined;
    return fastFmtObj(v);
  }

  function fastConsoleEnvOk(cur: number): boolean {
    return (
      cur !== 0 &&
      epochArr !== null &&
      cur === epochArr[2] &&
      (consoleProtoEpoch === cur || verifyConsoleProtosOnce(cur)) &&
      (lexCleanEpoch === cur || verifyLexCleanOnce(cur)) &&
      protoProbe !== null &&
      verifiedConsoleArr !== null &&
      boundJson !== null &&
      typeof globalThis === "object" &&
      (globalThis as unknown) === root &&
      protoProbe.globalThis === undefined &&
      typeof JSON === "object" &&
      (JSON as unknown) === boundJson &&
      protoProbe.JSON === undefined &&
      boundJson.stringify === boundStringify &&
      typeof __godottsxConsoleEntries === "object" &&
      __godottsxConsoleEntries === verifiedConsoleArr &&
      protoProbe.__godottsxConsoleEntries === undefined &&
      verifiedConsoleArr.length === 0 &&
      verifiedConsoleArr.toJSON === undefined
    );
  }

  function pushRingDirect(
    lv: string,
    msg: string,
    ts: number,
    sv: string | Array<string | null> | null,
    sv2: string | null | symbol,
    cur: number,
  ): boolean {
    let dst = 0;
    if (jsRingCount < 200) {
      dst = (jsRingHead + jsRingCount) % 200;
      jsRingCount += 1;
    } else {
      dst = jsRingHead;
      jsRingHead = (jsRingHead + 1) % 200;
    }
    jsRingLv[dst] = lv;
    jsRingMsg[dst] = msg;
    jsRingTs[dst] = ts;
    jsRingVals[dst] = sv;
    jsRingVal2[dst] = sv2;
    epochArr![6] = jsRingCount;
    const w7 = epochArr![7];
    if (w7 !== 0 && (w7 & 0x7fffffff) === (cur & 0x7fffffff)) {
      epochArr![7] = (0x80000000 | (cur & 0x7fffffff)) >>> 0;
    } else {
      directBufferedInTurn = 1;
    }
    return true;
  }

  function fastConsolePostFmtOk(cur: number): boolean {
    return (
      epochArr !== null &&
      epochArr[0] === cur &&
      (lexCleanEpoch === cur || verifyLexCleanOnce(cur)) &&
      protoProbe !== null &&
      boundJson !== null &&
      verifiedConsoleArr !== null &&
      typeof globalThis === "object" &&
      (globalThis as unknown) === root &&
      protoProbe.globalThis === undefined &&
      typeof JSON === "object" &&
      (JSON as unknown) === boundJson &&
      protoProbe.JSON === undefined &&
      boundJson.stringify === boundStringify &&
      typeof __godottsxConsoleEntries === "object" &&
      __godottsxConsoleEntries === verifiedConsoleArr &&
      protoProbe.__godottsxConsoleEntries === undefined &&
      verifiedConsoleArr.length === 0 &&
      verifiedConsoleArr.toJSON === undefined
    );
  }

  function fastConsolePush(
    level: string,
    n: number,
    a0: unknown,
    a1: unknown,
    argsObj: ArrayLike<unknown> | null,
    ts: number,
    fbCreate: ConsoleEntryFactoryFallback,
  ): boolean {
    if (epochArr === null || n < 1 || n > 8 || typeof ts !== "number" || !numIsFinite(ts)) {
      if (epochArr !== null) epochArr[7] = 0;
      return false;
    }
    const cur = epochArr[0];
    if (!fastConsoleEnvOk(cur)) {
      epochArr[7] = 0;
      return false;
    }
    if (n === 1) {
      const mayReenter =
        a0 !== null &&
        typeof a0 !== "string" &&
        typeof a0 !== "number" &&
        typeof a0 !== "boolean" &&
        a0 !== undefined;
      const s0 = fastFmtVal(a0);
      const msg = s0 === undefined ? "" : s0;
      if (
        (mayReenter && !fastConsolePostFmtOk(cur)) ||
        typeof msg !== "string" ||
        msg.length > 65535 ||
        (typeof s0 === "string" && s0.length > 65534)
      ) {
        epochArr[7] = 0;
        ((globalThis as unknown as { __godottsxConsoleEntries: unknown[] }).__godottsxConsoleEntries).push(
          fbCreate(level, msg, [s0], ts),
        );
        return true;
      }
      return pushRingDirect(level, msg, ts, s0 === undefined ? null : s0, NO_VAL2, cur);
    }
    if (n === 2) {
      const mayReenter =
        (a0 !== null &&
          typeof a0 !== "string" &&
          typeof a0 !== "number" &&
          typeof a0 !== "boolean" &&
          a0 !== undefined) ||
        (a1 !== null &&
          typeof a1 !== "string" &&
          typeof a1 !== "number" &&
          typeof a1 !== "boolean" &&
          a1 !== undefined);
      const s0 = fastFmtVal(a0);
      const s1 = fastFmtVal(a1);
      const msg = (s0 === undefined ? "" : s0) + " " + (s1 === undefined ? "" : s1);
      if (
        (mayReenter && !fastConsolePostFmtOk(cur)) ||
        msg.length > 65535 ||
        (typeof s0 === "string" && s0.length > 65534) ||
        (typeof s1 === "string" && s1.length > 65534)
      ) {
        epochArr[7] = 0;
        ((globalThis as unknown as { __godottsxConsoleEntries: unknown[] }).__godottsxConsoleEntries).push(
          fbCreate(level, msg, [s0, s1], ts),
        );
        return true;
      }
      return pushRingDirect(
        level,
        msg,
        ts,
        s0 === undefined ? null : s0,
        s1 === undefined ? null : s1,
        cur,
      );
    }
    let mayReenter = false;
    const snap = new Array<string | null>(n);
    const rawVals = new Array<string | undefined>(n);
    let msg = "";
    for (let j = 0; j < n; j += 1) {
      const aj = argsObj![j];
      if (
        aj !== null &&
        typeof aj !== "string" &&
        typeof aj !== "number" &&
        typeof aj !== "boolean" &&
        aj !== undefined
      ) {
        mayReenter = true;
      }
      const sj = fastFmtVal(aj);
      rawVals[j] = sj;
      if (typeof sj === "string") {
        snap[j] = sj;
        msg = j === 0 ? sj : msg + " " + sj;
      } else {
        snap[j] = null;
        if (j > 0) msg += " ";
      }
    }
    let tooLong = msg.length > 65535;
    if (!tooLong) {
      for (let j = 0; j < n; j += 1) {
        const rj = rawVals[j];
        if (typeof rj === "string" && rj.length > 65534) {
          tooLong = true;
          break;
        }
      }
    }
    if (tooLong || (mayReenter && !fastConsolePostFmtOk(cur))) {
      epochArr[7] = 0;
      ((globalThis as unknown as { __godottsxConsoleEntries: unknown[] }).__godottsxConsoleEntries).push(
        fbCreate(level, rawVals.join(" "), rawVals, ts),
      );
      return true;
    }
    return pushRingDirect(level, msg, ts, snap, NO_VAL2, cur);
  }

  function fmtLogPrim(v: unknown): string | undefined {
    if (v === undefined) return undefined;
    if (v === null) return "null";
    if (typeof v === "number") return numIsFinite(v) ? "" + v : "null";
    return v ? "true" : "false";
  }

  function fastLog2Direct(
    a0: unknown,
    a1: unknown,
    ts: number,
    fbCreate: ConsoleEntryFactoryFallback | undefined,
  ): boolean {
    if (epochArr === null || typeof ts !== "number" || !numIsFinite(ts)) {
      if (epochArr !== null) epochArr[7] = 0;
      return false;
    }
    const cur = epochArr[0];
    if (
      consoleProtoEpoch === cur
        ? cur === 0 || cur !== epochArr[2] || verifiedConsoleArr === null
        : cur === 0 ||
          cur !== epochArr[2] ||
          !verifyConsoleProtosOnce(cur) ||
          verifiedConsoleArr === null ||
          boundJson === null
    ) {
      epochArr[7] = 0;
      return false;
    }
    if (
      !(lexCleanEpoch === cur || verifyLexCleanOnce(cur)) ||
      protoProbe === null ||
      boundJson === null ||
      typeof JSON !== "object" ||
      (JSON as unknown) !== boundJson ||
      protoProbe.JSON !== undefined ||
      boundJson.stringify !== boundStringify ||
      emptyObj.stringify !== undefined ||
      typeof __godottsxConsoleEntries !== "object" ||
      verifiedConsoleArr === null ||
      __godottsxConsoleEntries !== verifiedConsoleArr ||
      protoProbe.__godottsxConsoleEntries !== undefined ||
      verifiedConsoleArr.length !== 0
    ) {
      epochArr[7] = 0;
      return false;
    }
    if (
      typeof a0 === "string" &&
      typeof a1 === "string" &&
      a0.length <= 65534 &&
      a1.length <= 65534 &&
      a0.length + 1 + a1.length <= 65535 &&
      typeof globalThis === "object" &&
      (globalThis as unknown) === root &&
      protoProbe.globalThis === undefined &&
      verifiedConsoleArr.toJSON === undefined
    ) {
      let dst = 0;
      if (jsRingCount < 200) {
        dst = (jsRingHead + jsRingCount) % 200;
        jsRingCount += 1;
      } else {
        dst = jsRingHead;
        jsRingHead = (jsRingHead + 1) % 200;
      }
      jsRingLv[dst] = "log";
      jsRingMsg[dst] = null;
      jsRingTs[dst] = ts;
      jsRingVals[dst] = a0;
      jsRingVal2[dst] = a1;
      epochArr[6] = jsRingCount;
      const w7 = epochArr[7];
      if (w7 !== 0 && (w7 & 0x7fffffff) === (cur & 0x7fffffff)) {
        epochArr[7] = (0x80000000 | (cur & 0x7fffffff)) >>> 0;
      } else {
        directBufferedInTurn = 1;
      }
      return true;
    }
    let mayReenter = false;
    let s0: string | undefined;
    if (typeof a0 === "string") {
      s0 = a0;
    } else if (a0 === undefined || a0 === null || typeof a0 === "number" || typeof a0 === "boolean") {
      s0 = fmtLogPrim(a0);
    } else {
      mayReenter = true;
      s0 = fastFmtObj(a0);
    }
    let s1: string | undefined;
    if (typeof a1 === "string") {
      s1 = a1;
    } else if (a1 === undefined || a1 === null || typeof a1 === "number" || typeof a1 === "boolean") {
      s1 = fmtLogPrim(a1);
    } else {
      mayReenter = true;
      s1 = fastFmtObj(a1);
    }
    const len0 = typeof s0 === "string" ? s0.length : 0;
    const len1 = typeof s1 === "string" ? s1.length : 0;
    if (
      !(
        len0 <= 65534 &&
        len1 <= 65534 &&
        len0 + 1 + len1 <= 65535 &&
        typeof globalThis === "object" &&
        (globalThis as unknown) === root &&
        protoProbe.globalThis === undefined &&
        verifiedConsoleArr.toJSON === undefined &&
        (!mayReenter ||
          (epochArr[0] === cur &&
            epochArr[2] === cur &&
            consoleProtoEpoch === cur &&
            (lexCleanEpoch === cur || verifyLexCleanOnce(cur)) &&
            typeof JSON === "object" &&
            (JSON as unknown) === boundJson &&
            protoProbe.JSON === undefined &&
            boundJson.stringify === boundStringify &&
            emptyObj.stringify === undefined &&
            typeof __godottsxConsoleEntries === "object" &&
            __godottsxConsoleEntries === verifiedConsoleArr &&
            protoProbe.__godottsxConsoleEntries === undefined &&
            verifiedConsoleArr.length === 0))
      )
    ) {
      epochArr[7] = 0;
      if (typeof fbCreate !== "function") return false;
      const msg = (s0 === undefined ? "" : s0) + " " + (s1 === undefined ? "" : s1);
      ((globalThis as unknown as { __godottsxConsoleEntries: unknown[] }).__godottsxConsoleEntries).push(
        fbCreate("log", msg, [s0, s1], ts),
      );
      return true;
    }
    let dst = 0;
    if (jsRingCount < 200) {
      dst = (jsRingHead + jsRingCount) % 200;
      jsRingCount += 1;
    } else {
      dst = jsRingHead;
      jsRingHead = (jsRingHead + 1) % 200;
    }
    jsRingLv[dst] = "log";
    jsRingMsg[dst] = null;
    jsRingTs[dst] = ts;
    jsRingVals[dst] = s0 === undefined ? null : s0;
    jsRingVal2[dst] = s1 === undefined ? null : s1;
    epochArr[6] = jsRingCount;
    const w7 = epochArr[7];
    if (w7 !== 0 && (w7 & 0x7fffffff) === (cur & 0x7fffffff)) {
      epochArr[7] = (0x80000000 | (cur & 0x7fffffff)) >>> 0;
    } else {
      directBufferedInTurn = 1;
    }
    return true;
  }

  function fastConsoleStatus(mode: boolean | number): number {
    const cur = epochArr !== null ? epochArr[0] : 0;
    if (cur === 0 || cur !== epochArr![2] || !(consoleProtoEpoch === cur || verifyConsoleProtosOnce(cur))) {
      directBufferedInTurn = 0;
      return -1;
    }
    if (
      protoProbe === null ||
      boundJson === null ||
      verifiedConsoleArr === null ||
      root.globalThis !== root ||
      protoProbe.globalThis !== undefined ||
      root.JSON !== boundJson ||
      protoProbe.JSON !== undefined ||
      boundJson.stringify !== boundStringify ||
      emptyObj.stringify !== undefined ||
      root.__godottsxConsoleEntries !== verifiedConsoleArr ||
      protoProbe.__godottsxConsoleEntries !== undefined ||
      verifiedConsoleArr.toJSON !== undefined
    ) {
      directBufferedInTurn = 0;
      return -1;
    }
    const len = verifiedConsoleArr.length;
    if (len === 0) {
      if (directBufferedInTurn !== 0) {
        if (!mode) return -1;
        directBufferedInTurn = 0;
        return mode === 2 ? 2 : 3;
      }
      return 0;
    }
    directBufferedInTurn = 0;
    if (!mode) return -1;
    if (mode === 2) {
      return bufferVerifiedConsoleNonEmpty(verifiedConsoleArr, len) ? 2 : -1;
    }
    return drainVerifiedConsoleNonEmpty(verifiedConsoleArr, len) !== undefined ? 1 : -1;
  }

  function fastConsoleDrain(canDrainNonEmpty: boolean): null | number | [unknown, string] | undefined {
    const st = fastConsoleStatus(canDrainNonEmpty);
    if (st === 0) {
      updateHooklessSnapshot();
      return null;
    }
    if (st === 3) {
      updateHooklessSnapshot();
      return 2;
    }
    if (st === 1) {
      updateHooklessSnapshot();
      return drainBox;
    }
    if (epochArr !== null) epochArr[4] = 0;
    return undefined;
  }

  function baseGuardsOk(): boolean {
    return (
      globalProtoValid &&
      protoProbe !== null &&
      globalProto !== null &&
      hostProto !== null &&
      fnProto !== null &&
      mapProto !== null &&
      typeof globalThis === "object" &&
      (globalThis as unknown) === root &&
      boundHost !== null &&
      boundInstances !== null &&
      getProto(root) === globalProto &&
      (globalProto === objProto || getProto(globalProto) === objProto) &&
      getProto(objProto) === null &&
      getProto(arrProto) === objProto &&
      !("__godottsxBackendTypedObjectRef" in arrProto) &&
      !("toJSON" in arrProto) &&
      ownEq(root, "globalThis", root) &&
      ownEq(root, "__godottsxNativeBehaviourHost", boundHost) &&
      !("globalThis" in globalProto) &&
      !("__godottsxNativeBehaviourHost" in globalProto) &&
      getProto(boundHost) === hostProto &&
      ownEq(boundHost, "instances", boundInstances) &&
      ownEq(fnProto, "call", stockCall) &&
      getProto(boundInstances) === mapProto &&
      !hasOwn(boundInstances, "get") &&
      !hasOwn(boundInstances, "has") &&
      !hasOwn(boundInstances, "set") &&
      !hasOwn(boundInstances, "delete") &&
      ownEq(mapProto, "get", stockMapGet) &&
      ownEq(mapProto, "has", stockMapHas) &&
      ownEq(mapProto, "set", stockMapSet) &&
      ownEq(mapProto, "delete", stockMapDelete)
    );
  }

  function dispatchGuardsOk(cur: number): boolean {
    const ok =
      baseGuardsOk() &&
      canonicalDispatch !== null &&
      hostProto !== null &&
      boundHost !== null &&
      stockNativeTypedLifecycle !== null &&
      ownEq(root, "__godottsxNativeDispatchTypedLifecycle", canonicalDispatch) &&
      !("__godottsxNativeDispatchTypedLifecycle" in globalProto!) &&
      !hasOwn(boundHost, "dispatchTypedLifecycle") &&
      !hasOwn(boundHost, "dispatchNativeTypedLifecycle") &&
      !hasOwn(boundHost, "resumeTypedInstance") &&
      ownEq(hostProto, "dispatchTypedLifecycle", stockTypedLifecycle) &&
      ownEq(hostProto, "dispatchNativeTypedLifecycle", stockNativeTypedLifecycle) &&
      getProto(stockNativeTypedLifecycle) === fnProto &&
      !hasOwn(stockNativeTypedLifecycle, "call") &&
      ownEq(hostProto, "resumeTypedInstance", stockResumeTyped) &&
      ownEq(promiseProto, "then", origPromiseThen);
    dispatchGuardsEpoch = ok && cur !== 0 ? cur : 0;
    return ok;
  }

  function fastDispatchGuardsOk(): boolean {
    const cur = epochArr !== null ? epochArr[0] : 0;
    return (
      cur !== 0 &&
      (lexCleanEpoch === cur || verifyLexCleanOnce(cur)) &&
      protoProbe !== null &&
      boundHost !== null &&
      boundInstances !== null &&
      stockNativeTypedLifecycle !== null &&
      canonicalDispatch !== null &&
      typeof globalThis === "object" &&
      (globalThis as unknown) === root &&
      protoProbe.globalThis === undefined &&
      typeof __godottsxNativeBehaviourHost === "object" &&
      __godottsxNativeBehaviourHost === boundHost &&
      protoProbe.__godottsxNativeBehaviourHost === undefined &&
      typeof __godottsxNativeDispatchTypedLifecycle === "function" &&
      __godottsxNativeDispatchTypedLifecycle === canonicalDispatch &&
      protoProbe.__godottsxNativeDispatchTypedLifecycle === undefined &&
      boundHost.instances === boundInstances &&
      boundHost.dispatchTypedLifecycle === stockTypedLifecycle &&
      boundHost.dispatchNativeTypedLifecycle === stockNativeTypedLifecycle &&
      boundHost.resumeTypedInstance === stockResumeTyped &&
      (stockNativeTypedLifecycle as unknown as { call: unknown }).call === stockCall &&
      promiseProto.then === origPromiseThen &&
      boundInstances.get === stockMapGet &&
      boundInstances.has === stockMapHas &&
      boundInstances.set === stockMapSet &&
      boundInstances.delete === stockMapDelete &&
      emptyArr.__godottsxBackendTypedObjectRef === undefined &&
      emptyArr.toJSON === undefined
    );
  }

  function destroyGuardsOk(cur: number): boolean {
    const ok =
      baseGuardsOk() &&
      canonicalUnregister !== null &&
      canonicalUnregisterByHandle !== null &&
      hostProto !== null &&
      boundHost !== null &&
      stockUnregisterNative !== null &&
      ownEq(root, "__godottsxNativeUnregisterInstance", canonicalUnregister) &&
      ownEq(root, "__godottsxNativeUnregisterInstanceByHandle", canonicalUnregisterByHandle) &&
      !("__godottsxNativeUnregisterInstance" in globalProto!) &&
      !("__godottsxNativeUnregisterInstanceByHandle" in globalProto!) &&
      !hasOwn(boundHost, "unregisterTypedInstance") &&
      !hasOwn(boundHost, "unregisterNativeTypedInstance") &&
      ownEq(hostProto, "unregisterTypedInstance", stockUnregisterTyped) &&
      ownEq(hostProto, "unregisterNativeTypedInstance", stockUnregisterNative) &&
      getProto(stockUnregisterNative) === fnProto &&
      !hasOwn(stockUnregisterNative, "call") &&
      ownEq(promiseProto, "then", origPromiseThen);
    destroyGuardsEpoch = ok && cur !== 0 ? cur : 0;
    return ok;
  }

  function fastDestroyOnlyOk(): boolean {
    const cur = epochArr !== null ? epochArr[0] : 0;
    return (
      cur !== 0 &&
      (lexCleanEpoch === cur || verifyLexCleanOnce(cur)) &&
      protoProbe !== null &&
      boundHost !== null &&
      stockUnregisterNative !== null &&
      canonicalUnregister !== null &&
      canonicalUnregisterByHandle !== null &&
      typeof __godottsxNativeUnregisterInstance === "function" &&
      __godottsxNativeUnregisterInstance === canonicalUnregister &&
      protoProbe.__godottsxNativeUnregisterInstance === undefined &&
      typeof __godottsxNativeUnregisterInstanceByHandle === "function" &&
      __godottsxNativeUnregisterInstanceByHandle === canonicalUnregisterByHandle &&
      protoProbe.__godottsxNativeUnregisterInstanceByHandle === undefined &&
      boundHost.unregisterTypedInstance === stockUnregisterTyped &&
      boundHost.unregisterNativeTypedInstance === stockUnregisterNative &&
      (stockUnregisterNative as unknown as { call: unknown }).call === stockCall
    );
  }

  function fastDestroyGuardsOk(): boolean {
    return (
      protoProbe !== null &&
      boundHost !== null &&
      boundInstances !== null &&
      fastDestroyOnlyOk() &&
      typeof globalThis === "object" &&
      (globalThis as unknown) === root &&
      protoProbe.globalThis === undefined &&
      typeof __godottsxNativeBehaviourHost === "object" &&
      __godottsxNativeBehaviourHost === boundHost &&
      protoProbe.__godottsxNativeBehaviourHost === undefined &&
      boundHost.instances === boundInstances &&
      promiseProto.then === origPromiseThen &&
      boundInstances.get === stockMapGet &&
      boundInstances.has === stockMapHas &&
      boundInstances.set === stockMapSet &&
      boundInstances.delete === stockMapDelete &&
      emptyArr.__godottsxBackendTypedObjectRef === undefined &&
      emptyArr.toJSON === undefined
    );
  }

  function checkHooklessProtos(cur: number): boolean {
    if (hooklessEpoch === cur) {
      if (hooklessProtos.length === 1) {
        if (
          hooklessProto0!._exit_tree !== undefined ||
          hooklessProto0!.OnExitTree !== undefined ||
          hooklessProto0!.OnDestroy !== undefined
        ) {
          epochArr![4] = 0;
          return false;
        }
        epochArr![4] = cur;
        return true;
      }
      for (let i = 0; i < hooklessProtos.length; i += 1) {
        const p = hooklessProtos[i];
        if (p._exit_tree !== undefined || p.OnExitTree !== undefined || p.OnDestroy !== undefined) {
          epochArr![4] = 0;
          return false;
        }
      }
      epochArr![4] = cur;
      return true;
    }
    for (let i = 0; i < hooklessProtos.length; i += 1) {
      const p = hooklessProtos[i];
      if ("_exit_tree" in p || "OnExitTree" in p || "OnDestroy" in p) {
        epochArr![4] = 0;
        return false;
      }
    }
    hooklessEpoch = cur;
    epochArr![4] = cur;
    return true;
  }

  function updateHooklessLight(cur: number): void {
    if (epochArr === null || hooklessProtos.length === 0) return;
    if (
      cur !== epochArr[1] ||
      dispatchGuardsEpoch !== cur ||
      !(lexCleanEpoch === cur || verifyLexCleanOnce(cur)) ||
      protoProbe === null ||
      boundHost === null ||
      typeof __godottsxNativeBehaviourHost !== "object" ||
      __godottsxNativeBehaviourHost !== boundHost ||
      protoProbe.__godottsxNativeBehaviourHost !== undefined ||
      typeof __godottsxNativeDispatchTypedLifecycle !== "function" ||
      __godottsxNativeDispatchTypedLifecycle !== canonicalDispatch ||
      protoProbe.__godottsxNativeDispatchTypedLifecycle !== undefined ||
      boundHost.instances !== boundInstances ||
      boundHost.dispatchTypedLifecycle !== stockTypedLifecycle ||
      boundHost.dispatchNativeTypedLifecycle !== stockNativeTypedLifecycle ||
      boundHost.resumeTypedInstance !== stockResumeTyped ||
      promiseProto.then !== origPromiseThen
    ) {
      epochArr[4] = 0;
      return;
    }
    if (!(destroyGuardsEpoch === cur ? fastDestroyOnlyOk() : destroyGuardsOk(cur))) {
      epochArr[4] = 0;
      return;
    }
    checkHooklessProtos(cur);
  }

  function keepHooklessAfterClean(cur: number): void {
    if (
      hooklessProtos.length === 1 &&
      cur === epochArr![1] &&
      dispatchGuardsEpoch === cur &&
      destroyGuardsEpoch === cur &&
      hooklessEpoch === cur &&
      protoProbe !== null &&
      boundHost !== null &&
      stockUnregisterNative !== null &&
      typeof __godottsxNativeBehaviourHost === "object" &&
      __godottsxNativeBehaviourHost === boundHost &&
      protoProbe.__godottsxNativeBehaviourHost === undefined &&
      typeof __godottsxNativeDispatchTypedLifecycle === "function" &&
      __godottsxNativeDispatchTypedLifecycle === canonicalDispatch &&
      protoProbe.__godottsxNativeDispatchTypedLifecycle === undefined &&
      boundHost.instances === boundInstances &&
      boundHost.dispatchTypedLifecycle === stockTypedLifecycle &&
      boundHost.dispatchNativeTypedLifecycle === stockNativeTypedLifecycle &&
      boundHost.resumeTypedInstance === stockResumeTyped &&
      promiseProto.then === origPromiseThen &&
      canonicalUnregister !== null &&
      canonicalUnregisterByHandle !== null &&
      typeof __godottsxNativeUnregisterInstance === "function" &&
      __godottsxNativeUnregisterInstance === canonicalUnregister &&
      protoProbe.__godottsxNativeUnregisterInstance === undefined &&
      typeof __godottsxNativeUnregisterInstanceByHandle === "function" &&
      __godottsxNativeUnregisterInstanceByHandle === canonicalUnregisterByHandle &&
      protoProbe.__godottsxNativeUnregisterInstanceByHandle === undefined &&
      boundHost.unregisterTypedInstance === stockUnregisterTyped &&
      boundHost.unregisterNativeTypedInstance === stockUnregisterNative &&
      (stockUnregisterNative as unknown as { call: unknown }).call === stockCall &&
      hooklessProto0!._exit_tree === undefined &&
      hooklessProto0!.OnExitTree === undefined &&
      hooklessProto0!.OnDestroy === undefined
    ) {
      epochArr![4] = cur;
    } else {
      updateHooklessLight(cur);
    }
  }

  function fastKeepHookless(cur: number): void {
    if (
      cur !== 0 &&
      (lexCleanEpoch === cur || verifyLexCleanOnce(cur)) &&
      protoProbe !== null &&
      typeof globalThis === "object" &&
      (globalThis as unknown) === root &&
      protoProbe.globalThis === undefined
    ) {
      keepHooklessAfterClean(cur);
    } else {
      updateHooklessLight(cur);
    }
  }

  function updateHooklessSnapshot(): void {
    if (epochArr === null || hooklessProtos.length === 0) return;
    const cur = epochArr[0];
    if (
      cur === 0 ||
      cur !== epochArr[1] ||
      cur !== epochArr[2] ||
      !(dispatchGuardsEpoch === cur ? fastDispatchGuardsOk() : dispatchGuardsOk(cur)) ||
      !(destroyGuardsEpoch === cur ? fastDestroyOnlyOk() : destroyGuardsOk(cur))
    ) {
      epochArr[4] = 0;
      return;
    }
    checkHooklessProtos(cur);
  }

  function verifyHookless(): boolean {
    if (hasDeferredDestroys()) return false;
    const cur = epochArr !== null ? epochArr[0] : 0;
    if (
      cur !== 0 &&
      cur === epochArr![1] &&
      cur === epochArr![2] &&
      consoleProtoEpoch === cur &&
      directBufferedInTurn === 0 &&
      (lexCleanEpoch === cur || verifyLexCleanOnce(cur)) &&
      protoProbe !== null &&
      boundJson !== null &&
      verifiedConsoleArr !== null &&
      typeof globalThis === "object" &&
      (globalThis as unknown) === root &&
      protoProbe.globalThis === undefined &&
      typeof JSON === "object" &&
      (JSON as unknown) === boundJson &&
      protoProbe.JSON === undefined &&
      boundJson.stringify === boundStringify &&
      emptyObj.stringify === undefined &&
      typeof __godottsxConsoleEntries === "object" &&
      __godottsxConsoleEntries === verifiedConsoleArr &&
      protoProbe.__godottsxConsoleEntries === undefined &&
      verifiedConsoleArr.toJSON === undefined &&
      verifiedConsoleArr.length === 0
    ) {
      if (hooklessProtos.length !== 0) {
        keepHooklessAfterClean(cur);
      } else {
        epochArr![4] = 0;
      }
      return epochArr![4] === cur;
    }
    if (fastConsoleStatus(false) !== 0) {
      if (epochArr !== null) epochArr[4] = 0;
      return false;
    }
    updateHooklessSnapshot();
    return epochArr !== null && epochArr[0] !== 0 && epochArr[4] === epochArr[0];
  }

  function canFastRegister(handle: string, className: string): number {
    if (hasDeferredDestroys()) flushDeferred();
    const curEpoch = epochArr !== null ? epochArr[0] : 0;
    const epochClean = curEpoch !== 0 && curEpoch === epochArr![1];
    if (
      !(epochClean && curEpoch === dispatchGuardsEpoch ? fastDispatchGuardsOk() : dispatchGuardsOk(curEpoch)) ||
      canonicalRegister === null ||
      boundHost === null ||
      hostProto === null ||
      boundInstances === null ||
      !(epochClean
        ? (lexCleanEpoch === curEpoch || verifyLexCleanOnce(curEpoch)) &&
          protoProbe !== null &&
          typeof __godottsxNativeRegisterInstance === "function" &&
          __godottsxNativeRegisterInstance === canonicalRegister &&
          protoProbe.__godottsxNativeRegisterInstance === undefined
        : ownEq(root, "__godottsxNativeRegisterInstance", canonicalRegister)) ||
      hasOwn(boundHost, "registerTypedInstance") ||
      !ownEq(hostProto, "registerTypedInstance", stockRegisterTyped) ||
      !hasOwn(boundHost, "factories")
    ) {
      return -2;
    }
    const factories = boundHost.factories;
    if (!className || !handle) return 4;
    if (maxActiveSlotBound !== 0) syncFastSlotsToBoundInstances();
    if (boundInstances.has(handle)) return 3;
    if (typeof factories[className] !== "function") return 2;
    return 1;
  }

  function fastRegister(
    handle: string,
    className: string,
    ownerWrapper: unknown,
    slotIdx: number,
    sourcePath: string,
  ): number {
    if (hasDeferredDestroys()) flushDeferred();
    const code = regVer!(handle, className, ownerWrapper, slotIdx);
    if ((code === 1 || code === 11) && slotIdx >= 0 && slotIdx < slotCapacity) {
      slotHandles[slotIdx] = handle;
      slotSourcePaths[slotIdx] = sourcePath;
      const ce = findClassByNameFast(className);
      slotClassIds[slotIdx] = ce !== undefined ? ce.classSlot : -1;
    }
    return code === 11 ? 1 : code;
  }

  function postAsyncConsoleStatus(): number {
    const cs = fastConsoleStatus(2);
    if (cs === 0 || cs === 2) {
      updateHooklessLight(epochArr![0]);
      return cs;
    }
    if (epochArr !== null) epochArr[4] = 0;
    return -1;
  }

  function finishTurnOp(op: unknown, methodId: number, packedMethodId: number, epochClean: boolean): unknown {
    if (op === undefined) {
      if (epochArr !== null) epochArr[4] = 0;
      return -2;
    }
    if (typeof op === "number") {
      if (op >= 1 && op <= 7 && (packedMethodId & 16) !== 0 && epochArr !== null) {
        const cs = fastConsoleStatus(2);
        if (cs === 0) {
          updateHooklessLight(epochArr[0]);
          return op | 16;
        }
        if (cs === 2) {
          updateHooklessLight(epochArr[0]);
          return op | 64;
        }
        if (cs === 1) {
          updateHooklessLight(epochArr[0]);
          return op | 32;
        }
      }
      if (epochArr !== null) epochArr[4] = 0;
      return op;
    }
    if (
      op &&
      typeof op === "object" &&
      getProto(op) === promiseProto &&
      (epochClean
        ? promiseProto.then === origPromiseThen && (op as { then?: unknown }).then === origPromiseThen
        : !hasOwn(op, "then") && ownEq(promiseProto, "then", origPromiseThen))
    ) {
      if ((packedMethodId & 16) !== 0 && epochClean && epochArr !== null) {
        const preCs = fastConsoleStatus(2);
        const cur = epochArr[0];
        if (preCs === 0 && cur !== 0) {
          updateHooklessLight(cur);
          epochArr[7] = (cur & 0x7fffffff) >>> 0;
        } else if (preCs === 2 && cur !== 0) {
          updateHooklessLight(cur);
          epochArr[7] = (0x80000000 | (cur & 0x7fffffff)) >>> 0;
        } else {
          epochArr[4] = 0;
          epochArr[7] = 0;
        }
      } else if (epochArr !== null) {
        epochArr[7] = 0;
      }
      return op;
    }
    if (epochArr !== null) epochArr[4] = 0;
    if (op && typeof (op as { then?: unknown }).then === "function") {
      const box = { s: 0, e: "" };
      const defCode = methodId === 2 ? 2 : methodId === 3 ? 3 : methodId === 5 ? 4 : 0;
      (op as PromiseLike<unknown>).then(
        function onOk(code: unknown) {
          box.s = typeof code === "number" ? code : defCode;
        },
        function onErr(err: unknown) {
          box.s = -1;
          box.e = String((err && (err as { message?: unknown }).message) || err);
        },
      );
      return box;
    }
    return 0;
  }

  function finishHotUpdateSlow(
    op: unknown,
    postCur: number,
    curEpoch: number,
    prevDirectBuf: number,
  ): unknown {
    if (
      epochArr !== null &&
      postCur === curEpoch &&
      postCur === epochArr[2] &&
      consoleProtoEpoch === postCur &&
      lexCleanEpoch === postCur &&
      boundJson !== null &&
      verifiedConsoleArr !== null &&
      typeof globalThis === "object" &&
      (globalThis as unknown) === root &&
      typeof __godottsxConsoleEntries === "object" &&
      __godottsxConsoleEntries === verifiedConsoleArr &&
      verifiedConsoleArr.length === 0 &&
      verifiedConsoleArr.toJSON === undefined &&
      typeof JSON === "object" &&
      (JSON as unknown) === boundJson &&
      boundJson.stringify === boundStringify
    ) {
      const isSync = typeof op === "number" && op >= 1 && op <= 7;
      const isProm =
        !isSync &&
        typeof op === "object" &&
        op !== null &&
        getProto(op) === promiseProto &&
        promiseProto.then === origPromiseThen &&
        (op as { then?: unknown }).then === origPromiseThen;
      if (isSync || isProm) {
        const hadBuf = directBufferedInTurn;
        directBufferedInTurn = prevDirectBuf;
        if (isSync) {
          if (hadBuf === 0 && hooklessProtos.length !== 0) fastKeepHookless(postCur);
          return (op as number) | (hadBuf !== 0 ? 64 : 16);
        }
        let w7 = (postCur & 0x7fffffff) >>> 0;
        if (hadBuf !== 0) w7 = (0x80000000 | w7) >>> 0;
        epochArr[7] = w7;
        return op;
      }
    }
    if (prevDirectBuf !== 0) directBufferedInTurn = 1;
    return finishTurnOp(op, 2, 18, true);
  }

  function syncDebugStateSlow(): void {
    if (!dbgEnabled) return;
    root.__godottsxNativeDebugState = pooledState;
    if (typeof __godottsxNativeDebugState !== "object" || __godottsxNativeDebugState !== pooledState) {
      lexCleanEpoch = 0;
    }
  }

  function setTurnDbgState(handle: string, sourcePath: string, evType: string): void {
    if (!dbgEnabled) return;
    if (
      pooledState.handle !== handle ||
      pooledState.eventType !== evType ||
      pooledState.sourcePath !== sourcePath
    ) {
      pooledState.eventType = evType;
      pooledState.sourcePath = sourcePath;
      pooledState.handle = handle;
    }
    if (pooledBp.length !== 0) pooledBp.length = 0;
    if (
      protoProbe === null ||
      typeof __godottsxNativeDebugState !== "object" ||
      __godottsxNativeDebugState !== pooledState ||
      protoProbe.__godottsxNativeDebugState !== undefined
    ) {
      syncDebugStateSlow();
    }
  }

  function checkHotUpdTurn(curEpoch: number, packed: number): boolean {
    const slotIdx = packed >>> 8;
    return (
      (packed & 31) === 18 &&
      curEpoch !== 0 &&
      curEpoch === epochArr![1] &&
      curEpoch === dispatchGuardsEpoch &&
      slotsEnabled() &&
      !hasDeferredDestroys() &&
      slotHandles[slotIdx] !== undefined &&
      slotSourcePaths[slotIdx] !== undefined &&
      fastDispatchGuardsOk()
    );
  }

  function checkHotExitTurn(curEpoch: number, packed: number): boolean {
    const slotIdx = packed >>> 8;
    return (
      (packed & 31) === 21 &&
      curEpoch !== 0 &&
      hasFastTimers &&
      curEpoch === epochArr![1] &&
      curEpoch === dispatchGuardsEpoch &&
      slotsEnabled() &&
      !hasDeferredDestroys() &&
      slotHandles[slotIdx] !== undefined &&
      slotSourcePaths[slotIdx] !== undefined &&
      fastDispatchGuardsOk()
    );
  }

  function prepHotTurnDbg(slotIdx: number, evType: string): number {
    const handle = slotHandles[slotIdx];
    const sourcePath = slotSourcePaths[slotIdx];
    if (handle === undefined || sourcePath === undefined) return -1;
    const prev = directBufferedInTurn;
    directBufferedInTurn = 0;
    if (epochArr![4] !== 0) epochArr![4] = 0;
    if (epochArr![7] !== 0) epochArr![7] = 0;
    setTurnDbgState(handle, sourcePath, evType);
    return prev;
  }

  function finishHotTurnSync(curEpoch: number, prevDirectBuf: number): unknown {
    if (!hotConsoleEmptyOk(curEpoch)) {
      return finishHotUpdateSlow(2, epochArr![0], curEpoch, prevDirectBuf);
    }
    const hadBuf = directBufferedInTurn;
    directBufferedInTurn = prevDirectBuf;
    if (hadBuf === 0 && hooklessProtos.length !== 0) keepHooklessAfterClean(curEpoch);
    return 18 + (hadBuf << 4) + (hadBuf << 5);
  }

  function finishHotTurnPromise(r: unknown, curEpoch: number, prevDirectBuf: number): unknown {
    if (
      !(
        typeof r === "object" &&
        r !== null &&
        getProto(r) === promiseProto &&
        promiseProto.then === origPromiseThen &&
        (r as { then?: unknown }).then === origPromiseThen &&
        hotConsoleEmptyOk(curEpoch)
      )
    ) {
      return finishHotUpdateSlow(r, epochArr![0], curEpoch, prevDirectBuf);
    }
    const hadBuf = directBufferedInTurn;
    directBufferedInTurn = prevDirectBuf;
    epochArr![7] = (((hadBuf << 31) | (curEpoch & 0x7fffffff)) >>> 0);
    return r;
  }

  function finishSyncConsoleClean(curEpoch: number, prevDirectBuf: number): number {
    if (!hotConsoleEmptyOk(curEpoch)) return -1;
    const hadBuf = directBufferedInTurn;
    directBufferedInTurn = prevDirectBuf;
    if (hooklessProtos.length !== 0) keepHooklessAfterClean(curEpoch);
    return 16 + (hadBuf << 4) + (hadBuf << 5);
  }

  function makeSpecHotUpd(
    cEntry: ClassDispatchEntry,
    cHost: BoundHostObject,
    cInstMap: Map<string, FastSlotRecord>,
    cMapGet: Function,
    cMapHas: Function,
    cMapSet: Function,
    cMapDel: Function,
    cStockTyped: Function,
    cStockNative: Function,
    cStockResume: Function,
    cStockCall: Function,
    cSlotRecs: Array<FastSlotRecord | undefined>,
    cUpdProto: object,
    cUpdFn: Function,
    isUpdate: boolean,
    isAsync: boolean,
  ): () => unknown {
    let warmArmed = 0;
    let warmIters = 0;
    const pProbe = protoProbe!;
    const eArr = epochArr!;
    const dArr = deltaArr!;
    const sCtrl = slotCtrl;

    if (isUpdate && isAsync) {
      return function hotUpdAsync2(): unknown {
        const packed = eArr[5];
        const curEpoch = eArr[0];
        const slotIdx = packed >>> 8;
        let srec: FastSlotRecord | undefined;
        let inst: BehaviourInstance;
        let handle: string | undefined;
        let sourcePath: string | undefined;
        if (
          !(
            curEpoch !== 0 &&
            curEpoch === cEntry.updEpoch &&
            (packed & 31) === 18 &&
            curEpoch === eArr[1] &&
            curEpoch === dispatchGuardsEpoch &&
            lexCleanEpoch === curEpoch &&
            (sCtrl === null || (sCtrl[0] === 0 && sCtrl[3] === 0)) &&
            (handle = slotHandles[slotIdx]) !== undefined &&
            (sourcePath = slotSourcePaths[slotIdx]) !== undefined &&
            typeof globalThis === "object" &&
            (globalThis as unknown) === root &&
            pProbe.globalThis === undefined &&
            typeof __godottsxNativeBehaviourHost === "object" &&
            __godottsxNativeBehaviourHost === cHost &&
            pProbe.__godottsxNativeBehaviourHost === undefined &&
            typeof __godottsxNativeDispatchTypedLifecycle === "function" &&
            __godottsxNativeDispatchTypedLifecycle === canonicalDispatch &&
            pProbe.__godottsxNativeDispatchTypedLifecycle === undefined &&
            cHost.instances === cInstMap &&
            cHost.dispatchTypedLifecycle === cStockTyped &&
            cHost.dispatchNativeTypedLifecycle === cStockNative &&
            cHost.resumeTypedInstance === cStockResume &&
            (cStockNative as unknown as { call: unknown }).call === cStockCall &&
            promiseProto.then === origPromiseThen &&
            cInstMap.get === cMapGet &&
            cInstMap.has === cMapHas &&
            cInstMap.set === cMapSet &&
            cInstMap.delete === cMapDel &&
            emptyArr.__godottsxBackendTypedObjectRef === undefined &&
            (srec = cSlotRecs[slotIdx]) !== undefined &&
            srec._jsbUpdClean === curEpoch &&
            !srec.destroying &&
            (inst = srec.instance) !== null &&
            typeof inst === "object" &&
            getProto(inst) === cUpdProto &&
            inst._process === undefined &&
            inst.Update === cUpdFn
          )
        ) {
          return fastSlotTurn();
        }
        const prevDirectBuf = directBufferedInTurn;
        directBufferedInTurn = 0;
        if (eArr[4] !== 0) eArr[4] = 0;
        if (eArr[7] !== 0) eArr[7] = 0;
        if (dbgEnabled) {
          if (
            pooledState.handle !== handle ||
            pooledState.eventType !== EV_UPD ||
            pooledState.sourcePath !== sourcePath
          ) {
            pooledState.eventType = EV_UPD;
            pooledState.sourcePath = sourcePath;
            pooledState.handle = handle;
          }
          if (pooledBp.length !== 0) pooledBp.length = 0;
          if (
            typeof __godottsxNativeDebugState !== "object" ||
            __godottsxNativeDebugState !== pooledState ||
            pProbe.__godottsxNativeDebugState !== undefined
          ) {
            syncDebugStateSlow();
          }
        }
        const r = inst.Update!(dArr[0]);
        const needArm = warmArmed === 0;
        if (needArm) {
          warmArmed = 1;
        }
        for (let w = 0; w < warmIters; w += 1) {
          if (w === 3999) warmIters = 0;
        }
        if (needArm) {
          warmIters = 4000;
        }
        const cConArr = verifiedConsoleArr;
        if (
          cConArr !== null &&
          typeof r === "object" &&
          r !== null &&
          getProto(r) === promiseProto &&
          promiseProto.then === origPromiseThen &&
          (r as { then?: unknown }).then === origPromiseThen &&
          eArr[0] === curEpoch &&
          eArr[2] === curEpoch &&
          consoleProtoEpoch === curEpoch &&
          lexCleanEpoch === curEpoch &&
          typeof globalThis === "object" &&
          (globalThis as unknown) === root &&
          pProbe.globalThis === undefined &&
          typeof JSON === "object" &&
          (JSON as unknown) === boundJson &&
          pProbe.JSON === undefined &&
          boundJson!.stringify === boundStringify &&
          emptyObj.stringify === undefined &&
          typeof __godottsxConsoleEntries === "object" &&
          __godottsxConsoleEntries === cConArr &&
          pProbe.__godottsxConsoleEntries === undefined &&
          cConArr.toJSON === undefined &&
          cConArr.length === 0
        ) {
          const hadBuf = directBufferedInTurn;
          directBufferedInTurn = prevDirectBuf;
          eArr[3] = 3;
          eArr[7] = (((hadBuf << 31) | (curEpoch & 0x7fffffff)) >>> 0);
          return r;
        }
        return finishHotUpdateSlow(r === undefined ? 2 : r, eArr[0], curEpoch, prevDirectBuf);
      };
    }

    if (isUpdate) {
      return function hotUpdSync2(): unknown {
        const packed = eArr[5];
        const curEpoch = eArr[0];
        const slotIdx = packed >>> 8;
        let srec: FastSlotRecord | undefined;
        let inst: BehaviourInstance;
        let handle: string | undefined;
        let sourcePath: string | undefined;
        if (
          !(
            curEpoch !== 0 &&
            curEpoch === cEntry.updEpoch &&
            (packed & 31) === 18 &&
            curEpoch === eArr[1] &&
            curEpoch === dispatchGuardsEpoch &&
            lexCleanEpoch === curEpoch &&
            (sCtrl === null || (sCtrl[0] === 0 && sCtrl[3] === 0)) &&
            (handle = slotHandles[slotIdx]) !== undefined &&
            (sourcePath = slotSourcePaths[slotIdx]) !== undefined &&
            typeof globalThis === "object" &&
            (globalThis as unknown) === root &&
            pProbe.globalThis === undefined &&
            typeof __godottsxNativeBehaviourHost === "object" &&
            __godottsxNativeBehaviourHost === cHost &&
            pProbe.__godottsxNativeBehaviourHost === undefined &&
            typeof __godottsxNativeDispatchTypedLifecycle === "function" &&
            __godottsxNativeDispatchTypedLifecycle === canonicalDispatch &&
            pProbe.__godottsxNativeDispatchTypedLifecycle === undefined &&
            cHost.instances === cInstMap &&
            cHost.dispatchTypedLifecycle === cStockTyped &&
            cHost.dispatchNativeTypedLifecycle === cStockNative &&
            cHost.resumeTypedInstance === cStockResume &&
            (cStockNative as unknown as { call: unknown }).call === cStockCall &&
            promiseProto.then === origPromiseThen &&
            cInstMap.get === cMapGet &&
            cInstMap.has === cMapHas &&
            cInstMap.set === cMapSet &&
            cInstMap.delete === cMapDel &&
            emptyArr.__godottsxBackendTypedObjectRef === undefined &&
            (srec = cSlotRecs[slotIdx]) !== undefined &&
            srec._jsbUpdClean === curEpoch &&
            !srec.destroying &&
            (inst = srec.instance) !== null &&
            typeof inst === "object" &&
            getProto(inst) === cUpdProto &&
            inst._process === undefined &&
            inst.Update === cUpdFn
          )
        ) {
          return fastSlotTurn();
        }
        const prevDirectBuf = directBufferedInTurn;
        directBufferedInTurn = 0;
        if (eArr[4] !== 0) eArr[4] = 0;
        if (eArr[7] !== 0) eArr[7] = 0;
        if (dbgEnabled) {
          if (
            pooledState.handle !== handle ||
            pooledState.eventType !== EV_UPD ||
            pooledState.sourcePath !== sourcePath
          ) {
            pooledState.eventType = EV_UPD;
            pooledState.sourcePath = sourcePath;
            pooledState.handle = handle;
          }
          if (pooledBp.length !== 0) pooledBp.length = 0;
          if (
            typeof __godottsxNativeDebugState !== "object" ||
            __godottsxNativeDebugState !== pooledState ||
            pProbe.__godottsxNativeDebugState !== undefined
          ) {
            syncDebugStateSlow();
          }
        }
        const r = inst.Update!(dArr[0]);
        const needArm = warmArmed === 0;
        if (needArm) {
          warmArmed = 1;
        }
        for (let w = 0; w < warmIters; w += 1) {
          if (w === 3999) warmIters = 0;
        }
        if (needArm) {
          warmIters = 4000;
        }
        const cConArr = verifiedConsoleArr;
        if (
          r === undefined &&
          cConArr !== null &&
          eArr[0] === curEpoch &&
          eArr[2] === curEpoch &&
          consoleProtoEpoch === curEpoch &&
          lexCleanEpoch === curEpoch &&
          typeof globalThis === "object" &&
          (globalThis as unknown) === root &&
          pProbe.globalThis === undefined &&
          typeof JSON === "object" &&
          (JSON as unknown) === boundJson &&
          pProbe.JSON === undefined &&
          boundJson!.stringify === boundStringify &&
          emptyObj.stringify === undefined &&
          typeof __godottsxConsoleEntries === "object" &&
          __godottsxConsoleEntries === cConArr &&
          pProbe.__godottsxConsoleEntries === undefined &&
          cConArr.toJSON === undefined &&
          cConArr.length === 0
        ) {
          const hadBuf = directBufferedInTurn;
          directBufferedInTurn = prevDirectBuf;
          if (hadBuf === 0 && hooklessProtos.length !== 0) keepHooklessAfterClean(curEpoch);
          return 18 + (hadBuf << 4) + (hadBuf << 5);
        }
        return finishHotUpdateSlow(r === undefined ? 2 : r, eArr[0], curEpoch, prevDirectBuf);
      };
    }

    return function hotUpd1(): unknown {
      const packed = eArr[5];
      const curEpoch = eArr[0];
      const slotIdx = packed >>> 8;
      let srec: FastSlotRecord | undefined;
      let inst: BehaviourInstance;
      let handle: string | undefined;
      let sourcePath: string | undefined;
      if (
        !(
          curEpoch !== 0 &&
          curEpoch === cEntry.updEpoch &&
          (packed & 31) === 18 &&
          curEpoch === eArr[1] &&
          curEpoch === dispatchGuardsEpoch &&
          lexCleanEpoch === curEpoch &&
          (sCtrl === null || (sCtrl[0] === 0 && sCtrl[3] === 0)) &&
          (handle = slotHandles[slotIdx]) !== undefined &&
          (sourcePath = slotSourcePaths[slotIdx]) !== undefined &&
          typeof globalThis === "object" &&
          (globalThis as unknown) === root &&
          pProbe.globalThis === undefined &&
          typeof __godottsxNativeBehaviourHost === "object" &&
          __godottsxNativeBehaviourHost === cHost &&
          pProbe.__godottsxNativeBehaviourHost === undefined &&
          typeof __godottsxNativeDispatchTypedLifecycle === "function" &&
          __godottsxNativeDispatchTypedLifecycle === canonicalDispatch &&
          pProbe.__godottsxNativeDispatchTypedLifecycle === undefined &&
          cHost.instances === cInstMap &&
          cHost.dispatchTypedLifecycle === cStockTyped &&
          cHost.dispatchNativeTypedLifecycle === cStockNative &&
          cHost.resumeTypedInstance === cStockResume &&
          (cStockNative as unknown as { call: unknown }).call === cStockCall &&
          promiseProto.then === origPromiseThen &&
          cInstMap.get === cMapGet &&
          cInstMap.has === cMapHas &&
          cInstMap.set === cMapSet &&
          cInstMap.delete === cMapDel &&
          emptyArr.__godottsxBackendTypedObjectRef === undefined &&
          (srec = cSlotRecs[slotIdx]) !== undefined &&
          srec._jsbUpdClean === curEpoch &&
          !srec.destroying &&
          (inst = srec.instance) !== null &&
          typeof inst === "object" &&
          getProto(inst) === cUpdProto &&
          inst._process === cUpdFn
        )
      ) {
        return fastSlotTurn();
      }
      const prevDirectBuf = directBufferedInTurn;
      directBufferedInTurn = 0;
      if (eArr[4] !== 0) eArr[4] = 0;
      if (eArr[7] !== 0) eArr[7] = 0;
      if (dbgEnabled) {
        if (
          pooledState.handle !== handle ||
          pooledState.eventType !== EV_UPD ||
          pooledState.sourcePath !== sourcePath
        ) {
          pooledState.eventType = EV_UPD;
          pooledState.sourcePath = sourcePath;
          pooledState.handle = handle;
        }
        if (pooledBp.length !== 0) pooledBp.length = 0;
        if (
          typeof __godottsxNativeDebugState !== "object" ||
          __godottsxNativeDebugState !== pooledState ||
          pProbe.__godottsxNativeDebugState !== undefined
        ) {
          syncDebugStateSlow();
        }
      }
      const r = inst._process!(dArr[0]);
      const needArm = warmArmed === 0;
      if (needArm) {
        warmArmed = 1;
      }
      for (let w = 0; w < warmIters; w += 1) {
        if (w === 3999) warmIters = 0;
      }
      if (needArm) {
        warmIters = 4000;
      }
      const isUndef = r === undefined;
      const cConArr = verifiedConsoleArr;
      if (
        cConArr !== null &&
        (isUndef ||
          (typeof r === "object" &&
            r !== null &&
            getProto(r) === promiseProto &&
            promiseProto.then === origPromiseThen &&
            (r as { then?: unknown }).then === origPromiseThen)) &&
        eArr[0] === curEpoch &&
        eArr[2] === curEpoch &&
        consoleProtoEpoch === curEpoch &&
        lexCleanEpoch === curEpoch &&
        typeof globalThis === "object" &&
        (globalThis as unknown) === root &&
        pProbe.globalThis === undefined &&
        typeof JSON === "object" &&
        (JSON as unknown) === boundJson &&
        pProbe.JSON === undefined &&
        boundJson!.stringify === boundStringify &&
        emptyObj.stringify === undefined &&
        typeof __godottsxConsoleEntries === "object" &&
        __godottsxConsoleEntries === cConArr &&
        pProbe.__godottsxConsoleEntries === undefined &&
        cConArr.toJSON === undefined &&
        cConArr.length === 0
      ) {
        const hadBuf = directBufferedInTurn;
        directBufferedInTurn = prevDirectBuf;
        if (isUndef) {
          if (hadBuf === 0 && hooklessProtos.length !== 0) keepHooklessAfterClean(curEpoch);
          return 18 + (hadBuf << 4) + (hadBuf << 5);
        }
        eArr[3] = 3;
        eArr[7] = (((hadBuf << 31) | (curEpoch & 0x7fffffff)) >>> 0);
        return r;
      }
      return finishHotUpdateSlow(isUndef ? 2 : r, eArr[0], curEpoch, prevDirectBuf);
    };
  }

  function makeSpecHotPhys(
    cEntry: ClassDispatchEntry,
    cHost: BoundHostObject,
    cInstMap: Map<string, FastSlotRecord>,
    cMapGet: Function,
    cMapHas: Function,
    cMapSet: Function,
    cMapDel: Function,
    cStockTyped: Function,
    cStockNative: Function,
    cStockResume: Function,
    cStockCall: Function,
    cSlotRecs: Array<FastSlotRecord | undefined>,
    cPhysProto: object,
    cPhysFn: Function,
  ): () => unknown {
    let phWarmArmed = 0;
    let phWarmIters = 0;
    const pProbe = protoProbe!;
    const eArr = epochArr!;
    const dArr = deltaArr!;
    const sCtrl = slotCtrl;

    return function hotPhys1(): unknown {
      const packed = eArr[5];
      const curEpoch = eArr[0];
      const slotIdx = packed >>> 8;
      let srec: FastSlotRecord | undefined;
      let inst: BehaviourInstance;
      let handle: string | undefined;
      let sourcePath: string | undefined;
      if (
        !(
          curEpoch !== 0 &&
          curEpoch === cEntry.physEpoch &&
          (packed & 31) === 19 &&
          curEpoch === eArr[1] &&
          curEpoch === dispatchGuardsEpoch &&
          lexCleanEpoch === curEpoch &&
          (sCtrl === null || (sCtrl[0] === 0 && sCtrl[3] === 0)) &&
          (handle = slotHandles[slotIdx]) !== undefined &&
          (sourcePath = slotSourcePaths[slotIdx]) !== undefined &&
          typeof globalThis === "object" &&
          (globalThis as unknown) === root &&
          pProbe.globalThis === undefined &&
          typeof __godottsxNativeBehaviourHost === "object" &&
          __godottsxNativeBehaviourHost === cHost &&
          pProbe.__godottsxNativeBehaviourHost === undefined &&
          typeof __godottsxNativeDispatchTypedLifecycle === "function" &&
          __godottsxNativeDispatchTypedLifecycle === canonicalDispatch &&
          pProbe.__godottsxNativeDispatchTypedLifecycle === undefined &&
          cHost.instances === cInstMap &&
          cHost.dispatchTypedLifecycle === cStockTyped &&
          cHost.dispatchNativeTypedLifecycle === cStockNative &&
          cHost.resumeTypedInstance === cStockResume &&
          (cStockNative as unknown as { call: unknown }).call === cStockCall &&
          promiseProto.then === origPromiseThen &&
          cInstMap.get === cMapGet &&
          cInstMap.has === cMapHas &&
          cInstMap.set === cMapSet &&
          cInstMap.delete === cMapDel &&
          emptyArr.__godottsxBackendTypedObjectRef === undefined &&
          (srec = cSlotRecs[slotIdx]) !== undefined &&
          srec._jsbPhysClean === curEpoch &&
          !srec.destroying &&
          (inst = srec.instance) !== null &&
          typeof inst === "object" &&
          getProto(inst) === cPhysProto &&
          inst._physics_process === cPhysFn
        )
      ) {
        return fastSlotTurn();
      }
      const prevDirectBuf = directBufferedInTurn;
      directBufferedInTurn = 0;
      if (eArr[4] !== 0) eArr[4] = 0;
      if (eArr[7] !== 0) eArr[7] = 0;
      if (dbgEnabled) {
        if (
          pooledState.handle !== handle ||
          pooledState.eventType !== EV_PHYS ||
          pooledState.sourcePath !== sourcePath
        ) {
          pooledState.eventType = EV_PHYS;
          pooledState.sourcePath = sourcePath;
          pooledState.handle = handle;
        }
        if (pooledBp.length !== 0) pooledBp.length = 0;
        if (
          typeof __godottsxNativeDebugState !== "object" ||
          __godottsxNativeDebugState !== pooledState ||
          pProbe.__godottsxNativeDebugState !== undefined
        ) {
          syncDebugStateSlow();
        }
      }
      const r = inst._physics_process!(dArr[0]);
      const needArm = phWarmArmed === 0;
      if (needArm) {
        phWarmArmed = 1;
      }
      for (let w = 0; w < phWarmIters; w += 1) {
        if (w === 3999) phWarmIters = 0;
      }
      if (needArm) {
        phWarmIters = 4000;
      }
      const isUndef = r === undefined;
      const cConArr = verifiedConsoleArr;
      if (
        cConArr !== null &&
        (isUndef ||
          (typeof r === "object" &&
            r !== null &&
            getProto(r) === promiseProto &&
            promiseProto.then === origPromiseThen &&
            (r as { then?: unknown }).then === origPromiseThen)) &&
        eArr[0] === curEpoch &&
        eArr[2] === curEpoch &&
        consoleProtoEpoch === curEpoch &&
        lexCleanEpoch === curEpoch &&
        typeof globalThis === "object" &&
        (globalThis as unknown) === root &&
        pProbe.globalThis === undefined &&
        typeof JSON === "object" &&
        (JSON as unknown) === boundJson &&
        pProbe.JSON === undefined &&
        boundJson!.stringify === boundStringify &&
        emptyObj.stringify === undefined &&
        typeof __godottsxConsoleEntries === "object" &&
        __godottsxConsoleEntries === cConArr &&
        pProbe.__godottsxConsoleEntries === undefined &&
        cConArr.toJSON === undefined &&
        cConArr.length === 0
      ) {
        const hadBuf = directBufferedInTurn;
        directBufferedInTurn = prevDirectBuf;
        if (isUndef) {
          if (hadBuf === 0 && hooklessProtos.length !== 0) keepHooklessAfterClean(curEpoch);
          return 19 + (hadBuf << 4) + (hadBuf << 5);
        }
        eArr[3] = 3;
        eArr[7] = (((hadBuf << 31) | (curEpoch & 0x7fffffff)) >>> 0);
        return r;
      }
      if (prevDirectBuf !== 0) directBufferedInTurn = 1;
      return finishTurnOp(isUndef ? 3 : r, 3, 19, true);
    };
  }

  function makeSpecHotExit(
    cEntry: ClassDispatchEntry,
    cExitProto: object,
    cExitFn: Function,
    cExitMode: number,
  ): () => unknown {
    let exWarmArmed = 0;
    let exWarmIters = 0;
    const isOnExitTree = cExitMode === 2;
    return function specHotExitTurn(): unknown {
      const packed = epochArr![5];
      const curEpoch = epochArr![0];
      const slotIdx = packed >>> 8;
      let srec: FastSlotRecord | undefined;
      let inst: BehaviourInstance;
      let handle: string | undefined;
      let sourcePath: string | undefined;
      if (
        !(
          curEpoch !== 0 &&
          curEpoch === cEntry.exitEpoch &&
          (packed & 31) === 21 &&
          hasFastTimers &&
          curEpoch === epochArr![1] &&
          curEpoch === dispatchGuardsEpoch &&
          (lexCleanEpoch === curEpoch || verifyLexCleanOnce(curEpoch)) &&
          slotsEnabled() &&
          !hasDeferredDestroys() &&
          (handle = slotHandles[slotIdx]) !== undefined &&
          (sourcePath = slotSourcePaths[slotIdx]) !== undefined &&
          protoProbe !== null &&
          boundHost !== null &&
          boundInstances !== null &&
          stockNativeTypedLifecycle !== null &&
          canonicalDispatch !== null &&
          typeof globalThis === "object" &&
          (globalThis as unknown) === root &&
          protoProbe.globalThis === undefined &&
          typeof __godottsxNativeBehaviourHost === "object" &&
          __godottsxNativeBehaviourHost === boundHost &&
          protoProbe.__godottsxNativeBehaviourHost === undefined &&
          typeof __godottsxNativeDispatchTypedLifecycle === "function" &&
          __godottsxNativeDispatchTypedLifecycle === canonicalDispatch &&
          protoProbe.__godottsxNativeDispatchTypedLifecycle === undefined &&
          boundHost.instances === boundInstances &&
          boundHost.dispatchTypedLifecycle === stockTypedLifecycle &&
          boundHost.dispatchNativeTypedLifecycle === stockNativeTypedLifecycle &&
          boundHost.resumeTypedInstance === stockResumeTyped &&
          (stockNativeTypedLifecycle as unknown as { call: unknown }).call === stockCall &&
          promiseProto.then === origPromiseThen &&
          boundInstances.get === stockMapGet &&
          boundInstances.has === stockMapHas &&
          boundInstances.set === stockMapSet &&
          boundInstances.delete === stockMapDelete &&
          emptyArr.__godottsxBackendTypedObjectRef === undefined &&
          emptyArr.toJSON === undefined &&
          slotRecords !== null &&
          (srec = slotRecords[slotIdx]) !== undefined &&
          srec._jsbExitClean === curEpoch &&
          !srec.destroying &&
          (inst = srec.instance) !== null &&
          typeof inst === "object" &&
          getProto(inst) === cExitProto &&
          (isOnExitTree ? inst._exit_tree === undefined && inst.OnExitTree === cExitFn : inst._exit_tree === cExitFn)
        )
      ) {
        return fastSlotTurn();
      }
      directBufferedInTurn = 0;
      if (epochArr![4] !== 0) epochArr![4] = 0;
      if (epochArr![7] !== 0) epochArr![7] = 0;
      if (dbgEnabled) {
        if (
          pooledState.handle !== handle ||
          pooledState.eventType !== EV_EXIT ||
          pooledState.sourcePath !== sourcePath
        ) {
          pooledState.eventType = EV_EXIT;
          pooledState.sourcePath = sourcePath;
          pooledState.handle = handle;
        }
        if (pooledBp.length !== 0) pooledBp.length = 0;
        if (
          typeof __godottsxNativeDebugState !== "object" ||
          __godottsxNativeDebugState !== pooledState ||
          protoProbe.__godottsxNativeDebugState !== undefined
        ) {
          syncDebugStateSlow();
        }
      }
      const timers = srec.timers;
      if (timers._jsbPend !== undefined) {
        timers.suspend();
      } else {
        timers._jsbAct = false;
        if (slotFlags !== null && slotIdx < slotFlags.length) {
          slotFlags[slotIdx] = (slotFlags[slotIdx] & ~1) | 2;
        }
      }
      const r = isOnExitTree ? inst.OnExitTree!() : inst._exit_tree!();
      const needArm = exWarmArmed === 0;
      if (needArm) {
        exWarmArmed = 1;
      }
      for (let w = 0; w < exWarmIters; w += 1) {
        if (w === 3999) exWarmIters = 0;
      }
      if (needArm) {
        exWarmIters = 4000;
      }
      if (r === undefined) {
        if (
          epochArr![0] === curEpoch &&
          epochArr![2] === curEpoch &&
          consoleProtoEpoch === curEpoch &&
          (lexCleanEpoch === curEpoch || verifyLexCleanOnce(curEpoch)) &&
          verifiedConsoleArr !== null &&
          boundJson !== null &&
          typeof globalThis === "object" &&
          (globalThis as unknown) === root &&
          protoProbe.globalThis === undefined &&
          typeof JSON === "object" &&
          (JSON as unknown) === boundJson &&
          protoProbe.JSON === undefined &&
          boundJson.stringify === boundStringify &&
          emptyObj.stringify === undefined &&
          typeof __godottsxConsoleEntries === "object" &&
          __godottsxConsoleEntries === verifiedConsoleArr &&
          protoProbe.__godottsxConsoleEntries === undefined &&
          verifiedConsoleArr.toJSON === undefined &&
          verifiedConsoleArr.length === 0
        ) {
          const hadBuf = directBufferedInTurn;
          directBufferedInTurn = 0;
          if (hooklessProtos.length !== 0) keepHooklessAfterClean(curEpoch);
          return 4 | (16 + (hadBuf << 4) + (hadBuf << 5));
        }
        return finishTurnOp(4, 5, 21, true);
      }
      const op = r;
      if (hotConsoleEmptyOk(curEpoch)) {
        if (typeof op === "number" && op >= 1 && op <= 7) {
          let retMask = 16;
          if (directBufferedInTurn !== 0) {
            directBufferedInTurn = 0;
            retMask = 64;
          }
          if (hooklessProtos.length !== 0) fastKeepHookless(curEpoch);
          return op | retMask;
        }
        if (
          typeof op === "object" &&
          op !== null &&
          getProto(op) === promiseProto &&
          promiseProto.then === origPromiseThen &&
          (op as { then?: unknown }).then === origPromiseThen
        ) {
          let w7 = (curEpoch & 0x7fffffff) >>> 0;
          if (directBufferedInTurn !== 0) {
            directBufferedInTurn = 0;
            w7 = (0x80000000 | w7) >>> 0;
          }
          if (hooklessProtos.length !== 0) fastKeepHookless(curEpoch);
          epochArr![7] = w7;
          return op;
        }
      }
      return finishTurnOp(op, 5, 21, true);
    };
  }

  function makeSpecHooklessReg(
    cEntry: ClassDispatchEntry,
    cClsSlot: number,
    cClsName: string,
    cFac: BehaviourFactory,
    cProto: Record<string, unknown>,
  ) {
    let hkWarmArmed = 0;
    let hkWarmIters = 0;
    return function specRegisterHookless(
      handle: string,
      className: string,
      ownerWrapper: unknown,
      sourcePath: string,
      verifiedFactories: Record<string, BehaviourFactory>,
    ): unknown {
      if (epochArr === null) return -200;
      const curEpoch = epochArr[0];
      const w5 = epochArr[5];
      const slotIdx = w5 >>> 5;
      if (
        curEpoch === 0 ||
        curEpoch !== cEntry.hooklessEpoch ||
        className !== cClsName ||
        !slotsEnabled() ||
        slotIdx >= slotCapacity ||
        slotRecords === null ||
        !hasFastTimers ||
        boundObjRefCtor === null ||
        boundTimersCtor === null ||
        boundTimerCfg === null ||
        trustedRefSym === null ||
        boundInstances === null
      ) {
        return -202;
      }
      const prevDirectBuf = directBufferedInTurn;
      directBufferedInTurn = 0;
      const factory = prepRegStartGuards(handle, className, verifiedFactories);
      if (typeof factory === "number") {
        directBufferedInTurn = prevDirectBuf;
        return factory;
      }
      if (factory !== cFac) {
        directBufferedInTurn = prevDirectBuf;
        return -202;
      }
      if (boundInstances.size !== 0 && boundInstances.has(handle)) {
        directBufferedInTurn = prevDirectBuf;
        return -103;
      }
      for (let si = 0; si < maxActiveSlotBound; si += 1) {
        if (slotHandles[si] === handle) {
          directBufferedInTurn = prevDirectBuf;
          return -103;
        }
      }
      if (slotIdx >= maxActiveSlotBound) maxActiveSlotBound = slotIdx + 1;
      const packedMethodId = w5 & 31;
      const eventType = EV_TYPES[1];
      const mb = new boundObjRefCtor(ownerWrapper, trustedRefSym);
      const timers = new boundTimersCtor(boundTimerCfg, true, slotIdx);
      let inst: BehaviourInstance;
      try {
        inst = cFac(mb, timers);
      } catch (err) {
        timers.suspend();
        throw err;
      }
      const srec = makeFastSlotRec(inst, timers, slotIdx);
      slotRecords[slotIdx] = srec;
      slotHandles[slotIdx] = handle;
      slotSourcePaths[slotIdx] = sourcePath;
      slotClassIds[slotIdx] = cClsSlot;
      epochArr[3] = 2;
      const postEpoch = epochArr[0];
      if (
        postEpoch === curEpoch &&
        slotsEnabled() &&
        inst !== null &&
        typeof inst === "object" &&
        getProto(inst) === cProto &&
        cProto !== objProto &&
        inst.Awake === undefined &&
        inst._ready === undefined &&
        inst.Start === undefined &&
        inst._process === undefined &&
        inst.Update === undefined &&
        inst._physics_process === undefined &&
        inst._input === undefined &&
        inst._exit_tree === undefined &&
        inst.OnExitTree === undefined &&
        inst.OnDestroy === undefined &&
        (packedMethodId & 16) !== 0 &&
        postEpoch === epochArr[1] &&
        postEpoch === epochArr[2] &&
        dispatchGuardsEpoch === postEpoch &&
        consoleProtoEpoch === postEpoch &&
        (lexCleanEpoch === postEpoch || verifyLexCleanOnce(postEpoch)) &&
        protoProbe !== null &&
        boundHost !== null &&
        stockNativeTypedLifecycle !== null &&
        canonicalDispatch !== null &&
        verifiedConsoleArr !== null &&
        boundJson !== null &&
        typeof globalThis === "object" &&
        (globalThis as unknown) === root &&
        protoProbe.globalThis === undefined &&
        typeof __godottsxNativeBehaviourHost === "object" &&
        __godottsxNativeBehaviourHost === boundHost &&
        protoProbe.__godottsxNativeBehaviourHost === undefined &&
        typeof __godottsxNativeDispatchTypedLifecycle === "function" &&
        __godottsxNativeDispatchTypedLifecycle === canonicalDispatch &&
        protoProbe.__godottsxNativeDispatchTypedLifecycle === undefined &&
        boundHost.instances === boundInstances &&
        boundHost.dispatchTypedLifecycle === stockTypedLifecycle &&
        boundHost.dispatchNativeTypedLifecycle === stockNativeTypedLifecycle &&
        boundHost.resumeTypedInstance === stockResumeTyped &&
        (stockNativeTypedLifecycle as unknown as { call: unknown }).call === stockCall &&
        promiseProto.then === origPromiseThen &&
        boundInstances.get === stockMapGet &&
        boundInstances.has === stockMapHas &&
        boundInstances.set === stockMapSet &&
        boundInstances.delete === stockMapDelete &&
        emptyArr.__godottsxBackendTypedObjectRef === undefined &&
        emptyArr.toJSON === undefined &&
        typeof JSON === "object" &&
        (JSON as unknown) === boundJson &&
        protoProbe.JSON === undefined &&
        boundJson.stringify === boundStringify &&
        emptyObj.stringify === undefined &&
        typeof __godottsxConsoleEntries === "object" &&
        __godottsxConsoleEntries === verifiedConsoleArr &&
        protoProbe.__godottsxConsoleEntries === undefined &&
        verifiedConsoleArr.toJSON === undefined &&
        verifiedConsoleArr.length === 0
      ) {
        srec.hooklessReady = true;
        srec.started = true;
        slotFlags![slotIdx] = (slotFlags![slotIdx] & 67) | 12;
        if (dbgEnabled) {
          if (
            pooledState.handle !== handle ||
            pooledState.eventType !== eventType ||
            pooledState.sourcePath !== sourcePath
          ) {
            pooledState.eventType = eventType;
            pooledState.sourcePath = sourcePath;
            pooledState.handle = handle;
          }
          if (pooledBp.length !== 0) pooledBp.length = 0;
          if (
            typeof __godottsxNativeDebugState !== "object" ||
            __godottsxNativeDebugState !== pooledState ||
            protoProbe.__godottsxNativeDebugState !== undefined
          ) {
            syncDebugStateSlow();
          }
        }
        if (
          hooklessProtos.length === 1 &&
          cProto === hooklessProto0 &&
          destroyGuardsEpoch === postEpoch &&
          hooklessEpoch === postEpoch &&
          canonicalUnregister !== null &&
          canonicalUnregisterByHandle !== null &&
          stockUnregisterNative !== null &&
          typeof __godottsxNativeUnregisterInstance === "function" &&
          __godottsxNativeUnregisterInstance === canonicalUnregister &&
          protoProbe.__godottsxNativeUnregisterInstance === undefined &&
          typeof __godottsxNativeUnregisterInstanceByHandle === "function" &&
          __godottsxNativeUnregisterInstanceByHandle === canonicalUnregisterByHandle &&
          protoProbe.__godottsxNativeUnregisterInstanceByHandle === undefined &&
          boundHost.unregisterTypedInstance === stockUnregisterTyped &&
          boundHost.unregisterNativeTypedInstance === stockUnregisterNative &&
          (stockUnregisterNative as unknown as { call: unknown }).call === stockCall
        ) {
          epochArr[4] = postEpoch;
        } else if (hooklessProtos.length !== 0) {
          updateHooklessLight(postEpoch);
        }
        const hadBuf = directBufferedInTurn;
        directBufferedInTurn = prevDirectBuf;
        const needArm = hkWarmArmed === 0;
        if (needArm) {
          hkWarmArmed = 1;
        }
        for (let w = 0; w < hkWarmIters; w += 1) {
          if (w === 3999) hkWarmIters = 0;
        }
        if (needArm) {
          hkWarmIters = 4000;
        }
        return 17 + (hadBuf << 4) + (hadBuf << 5);
      }
      let regCode = 1;
      let ip: object | null = null;
      if (inst !== null && typeof inst === "object") {
        ip = getProto(inst);
        if (inst.Start === undefined && inst._ready === undefined && inst.Awake === undefined) {
          regCode = learnHooklessInstanceSlow(inst, ip, srec, slotIdx, postEpoch, className, cFac);
        }
      }
      return finishRegStartPostFactory(
        handle,
        sourcePath,
        eventType,
        curEpoch,
        packedMethodId,
        slotIdx,
        prevDirectBuf,
        regCode,
        srec,
        inst,
        ip,
        className,
        cFac,
      );
    };
  }

  function makeSpecStart(cEntry: ClassDispatchEntry) {
    const cProto = cEntry.proto as BehaviourInstance;
    const cStartFn = cEntry.startFn!;
    const isReady = cEntry.startMode === 1;
    let stWarmArmed = 0;
    let stWarmIters = 0;
    return function specRunStart(inst: BehaviourInstance, srec: FastSlotRecord, postEpoch: number): unknown {
      if (
        cEntry.startEpoch !== postEpoch ||
        getProto(inst) !== cProto ||
        cProto === objProto
      ) {
        return NO_HOT_START;
      }
      let matched = false;
      if (cEntry.startHooksPlain) {
        if (
          inst.Awake === undefined &&
          (isReady
            ? inst._ready === cStartFn && cProto._ready === cStartFn
            : inst._ready === undefined &&
              inst.Start === cStartFn &&
              cProto._ready === undefined &&
              cProto.Start === cStartFn)
        ) {
          if (inst._process === cEntry.startProcVal && inst.Update === cEntry.startUpdVal) {
            srec._jsbUpdClean = postEpoch;
          }
          if (inst._physics_process === cEntry.startPhysVal) {
            srec._jsbPhysClean = postEpoch;
          }
          if (inst._exit_tree === cEntry.startExitTreeVal && inst.OnExitTree === cEntry.startOnExitVal) {
            srec._jsbExitClean = postEpoch;
          }
          if (inst.OnDestroy === cEntry.startDestroyVal) {
            srec._jsbDestroyClean = postEpoch;
          }
          matched = true;
        }
      } else if (
        (!("Awake" in inst) || inst.Awake === undefined) &&
        (!("_ready" in inst) || !hasOwn(inst, "_ready")) &&
        (isReady
          ? inst._ready === cStartFn && cProto._ready === cStartFn
          : !hasOwn(inst, "Start") &&
            inst._ready === undefined &&
            inst.Start === cStartFn &&
            cProto._ready === undefined &&
            cProto.Start === cStartFn)
      ) {
        const mask = cEntry.startProtoMask;
        if (
          ((mask & 1) !== 0 ? !hasOwn(inst, "_process") : !("_process" in inst)) &&
          ((mask & 2) !== 0 ? !hasOwn(inst, "Update") : !("Update" in inst))
        ) {
          srec._jsbUpdClean = postEpoch;
        }
        if ((mask & 32) !== 0 ? !hasOwn(inst, "_physics_process") : !("_physics_process" in inst)) {
          srec._jsbPhysClean = postEpoch;
        }
        if (
          ((mask & 4) !== 0 ? !hasOwn(inst, "_exit_tree") : !("_exit_tree" in inst)) &&
          ((mask & 8) !== 0 ? !hasOwn(inst, "OnExitTree") : !("OnExitTree" in inst))
        ) {
          srec._jsbExitClean = postEpoch;
        }
        if ((mask & 16) !== 0 ? !hasOwn(inst, "OnDestroy") : !("OnDestroy" in inst)) {
          srec._jsbDestroyClean = postEpoch;
        }
        matched = true;
      }
      if (!matched) return NO_HOT_START;
      const r = isReady ? inst._ready!() : inst.Start!();
      const needArm = stWarmArmed === 0;
      if (needArm) {
        stWarmArmed = 1;
      }
      for (let w = 0; w < stWarmIters; w += 1) {
        if (w === 3999) stWarmIters = 0;
      }
      if (needArm) {
        stWarmIters = 4000;
      }
      return r;
    };
  }

  function makeSpecDestroy(cEntry: ClassDispatchEntry): (inst: BehaviourInstance) => unknown {
    const cProto = cEntry.proto as BehaviourInstance;
    const cDestroyFn = cEntry.destroyFn;
    const hasDestroyFn = cEntry.destroyMode === 1;
    return function specDestroyCall(inst: BehaviourInstance): unknown {
      if (
        inst !== null &&
        typeof inst === "object" &&
        getProto(inst) === cProto &&
        inst.OnDestroy === cDestroyFn &&
        cProto.OnDestroy === cDestroyFn
      ) {
        return hasDestroyFn ? inst.OnDestroy!() : undefined;
      }
      return inst.OnDestroy?.();
    };
  }

  function configureClassEntryForEpoch(
    entry: ClassDispatchEntry,
    p: object,
    curEpoch: number,
  ): void {
    const recP = p as Record<string, unknown>;
    if (
      !("Awake" in recP) &&
      !("_ready" in recP) &&
      !("Start" in recP) &&
      !("_process" in recP) &&
      !("Update" in recP) &&
      !("_physics_process" in recP) &&
      !("_input" in recP) &&
      onHooklessProto(p)
    ) {
      entry.isHookless = true;
      entry.hooklessEpoch = curEpoch;
      if (entry.specHooklessReg === null && entry.factory !== null && entry.className.length > 0) {
        entry.specHooklessReg = makeSpecHooklessReg(
          entry,
          entry.classSlot,
          entry.className,
          entry.factory,
          recP,
        );
      }
      return;
    }

    entry.isHookless = false;
    entry.hooklessEpoch = 0;

    if (
      epochArr !== null &&
      deltaArr !== null &&
      protoProbe !== null &&
      canonicalDispatch !== null &&
      boundHost !== null &&
      boundInstances !== null &&
      slotRecords !== null
    ) {
      const dp = getOwnDesc(p, "_process");
      if (dp !== undefined && "value" in dp && typeof dp.value === "function") {
        const fn = dp.value as Function;
        const rebuild = entry.specHotUpd === null || entry.updMode !== 1 || entry.updFn !== fn;
        entry.updEpoch = curEpoch;
        entry.updMode = 1;
        entry.updFn = fn;
        if (lexCleanEpoch !== curEpoch) verifyLexCleanOnce(curEpoch);
        if (consoleProtoEpoch !== curEpoch) verifyConsoleProtosOnce(curEpoch);
        if (rebuild) {
          const spec = makeSpecHotUpd(
            entry,
            boundHost,
            boundInstances,
            stockMapGet!,
            stockMapHas!,
            stockMapSet!,
            stockMapDelete!,
            stockTypedLifecycle!,
            stockNativeTypedLifecycle!,
            stockResumeTyped!,
            stockCall!,
            slotRecords,
            p,
            fn,
            false,
            false,
          );
          entry.specHotUpd = spec;
          classSpecUpdFns[entry.classSlot] = spec;
        }
      } else if (!("_process" in recP)) {
        const du = getOwnDesc(p, "Update");
        if (du !== undefined && "value" in du && typeof du.value === "function") {
          const fn = du.value as Function;
          const isAsy = fnProto !== null && getProto(fn) !== fnProto;
          const rebuild = entry.specHotUpd === null || entry.updMode !== 2 || entry.updFn !== fn;
          entry.updEpoch = curEpoch;
          entry.updMode = 2;
          entry.updFn = fn;
          if (lexCleanEpoch !== curEpoch) verifyLexCleanOnce(curEpoch);
          if (consoleProtoEpoch !== curEpoch) verifyConsoleProtosOnce(curEpoch);
          if (rebuild) {
            const spec = makeSpecHotUpd(
              entry,
              boundHost,
              boundInstances,
              stockMapGet!,
              stockMapHas!,
              stockMapSet!,
              stockMapDelete!,
              stockTypedLifecycle!,
              stockNativeTypedLifecycle!,
              stockResumeTyped!,
              stockCall!,
              slotRecords,
              p,
              fn,
              true,
              isAsy,
            );
            entry.specHotUpd = spec;
            classSpecUpdFns[entry.classSlot] = spec;
          }
        }
      }

      const dph = getOwnDesc(p, "_physics_process");
      if (dph !== undefined && "value" in dph && typeof dph.value === "function") {
        const fn = dph.value as Function;
        const rebuild = entry.specHotPhys === null || entry.physFn !== fn;
        entry.physEpoch = curEpoch;
        entry.physFn = fn;
        if (lexCleanEpoch !== curEpoch) verifyLexCleanOnce(curEpoch);
        if (consoleProtoEpoch !== curEpoch) verifyConsoleProtosOnce(curEpoch);
        if (rebuild) {
          const spec = makeSpecHotPhys(
            entry,
            boundHost,
            boundInstances,
            stockMapGet!,
            stockMapHas!,
            stockMapSet!,
            stockMapDelete!,
            stockTypedLifecycle!,
            stockNativeTypedLifecycle!,
            stockResumeTyped!,
            stockCall!,
            slotRecords,
            p,
            fn,
          );
          entry.specHotPhys = spec;
          classSpecPhysFns[entry.classSlot] = spec;
        }
      }
    }

    const de = getOwnDesc(p, "_exit_tree");
    if (de !== undefined && "value" in de && typeof de.value === "function") {
      const fn = de.value as Function;
      const rebuild = entry.specHotExit === null || entry.exitMode !== 1 || entry.exitFn !== fn;
      entry.exitEpoch = curEpoch;
      entry.exitMode = 1;
      entry.exitFn = fn;
      if (rebuild) {
        const spec = makeSpecHotExit(entry, p, fn, 1);
        entry.specHotExit = spec;
        classSpecExitFns[entry.classSlot] = spec;
      }
    } else if (!("_exit_tree" in recP)) {
      const doDesc = getOwnDesc(p, "OnExitTree");
      if (doDesc !== undefined && "value" in doDesc && typeof doDesc.value === "function") {
        const fn = doDesc.value as Function;
        const rebuild = entry.specHotExit === null || entry.exitMode !== 2 || entry.exitFn !== fn;
        entry.exitEpoch = curEpoch;
        entry.exitMode = 2;
        entry.exitFn = fn;
        if (rebuild) {
          const spec = makeSpecHotExit(entry, p, fn, 2);
          entry.specHotExit = spec;
          classSpecExitFns[entry.classSlot] = spec;
        }
      }
    }

    const dd = getOwnDesc(p, "OnDestroy");
    if (dd !== undefined && "value" in dd && typeof dd.value === "function") {
      const fn = dd.value as Function;
      const rebuild = entry.specDestroy === null || entry.destroyMode !== 1 || entry.destroyFn !== fn;
      entry.destroyEpoch = curEpoch;
      entry.destroyMode = 1;
      entry.destroyFn = fn;
      if (rebuild) entry.specDestroy = makeSpecDestroy(entry);
    } else if (!("OnDestroy" in recP)) {
      const rebuild = entry.specDestroy === null || entry.destroyMode !== 2 || entry.destroyFn !== undefined;
      entry.destroyEpoch = curEpoch;
      entry.destroyMode = 2;
      entry.destroyFn = undefined;
      if (rebuild) entry.specDestroy = makeSpecDestroy(entry);
    }

    if (!("Awake" in recP)) {
      let sMode = 0;
      let sFn: Function | null = null;
      const dr = getOwnDesc(p, "_ready");
      if (dr !== undefined && "value" in dr && typeof dr.value === "function") {
        sMode = 1;
        sFn = dr.value as Function;
      } else if (!("_ready" in recP)) {
        const ds = getOwnDesc(p, "Start");
        if (ds !== undefined && "value" in ds && typeof ds.value === "function") {
          sMode = 2;
          sFn = ds.value as Function;
        }
      }
      if (sMode !== 0 && sFn !== null) {
        const rebuild = entry.specStart === null || entry.startMode !== sMode || entry.startFn !== sFn;
        entry.startEpoch = curEpoch;
        entry.startMode = sMode;
        entry.startFn = sFn;
        entry.startProtoMask =
          ("_process" in recP ? 1 : 0) |
          ("Update" in recP ? 2 : 0) |
          ("_exit_tree" in recP ? 4 : 0) |
          ("OnExitTree" in recP ? 8 : 0) |
          ("OnDestroy" in recP ? 16 : 0) |
          ("_physics_process" in recP ? 32 : 0);
        const pv = protoDataOrUndef(p, "_process");
        const uv = protoDataOrUndef(p, "Update");
        const phv = protoDataOrUndef(p, "_physics_process");
        const ev = protoDataOrUndef(p, "_exit_tree");
        const ov = protoDataOrUndef(p, "OnExitTree");
        const dv = protoDataOrUndef(p, "OnDestroy");
        if (
          pv !== UNPLAIN_HOOK &&
          uv !== UNPLAIN_HOOK &&
          phv !== UNPLAIN_HOOK &&
          ev !== UNPLAIN_HOOK &&
          ov !== UNPLAIN_HOOK &&
          dv !== UNPLAIN_HOOK
        ) {
          entry.startHooksPlain = true;
          entry.startProcVal = pv;
          entry.startUpdVal = uv;
          entry.startPhysVal = phv;
          entry.startExitTreeVal = ev;
          entry.startOnExitVal = ov;
          entry.startDestroyVal = dv;
        } else {
          entry.startHooksPlain = false;
          entry.startProcVal = undefined;
          entry.startUpdVal = undefined;
          entry.startPhysVal = undefined;
          entry.startExitTreeVal = undefined;
          entry.startOnExitVal = undefined;
          entry.startDestroyVal = undefined;
        }
        if (rebuild) entry.specStart = makeSpecStart(entry);
      }
    }
  }

  function getOrCreateClassEntry(
    className: string,
    factory: BehaviourFactory | null,
    proto: object,
    curEpoch: number,
  ): ClassDispatchEntry | null {
    if (proto === objProto) return null;
    let entry = classByProto.get(proto);
    if (entry === undefined) {
      if (classEntries.length >= MAX_CLASSES) return null;
      const clsSlot = classEntries.length;
      entry = {
        classSlot: clsSlot,
        className,
        factory,
        proto,
        isHookless: false,
        hooklessEpoch: 0,
        updEpoch: 0,
        updMode: 0,
        updFn: null,
        physEpoch: 0,
        physFn: null,
        exitEpoch: 0,
        exitMode: 0,
        exitFn: null,
        startEpoch: 0,
        startMode: 0,
        startFn: null,
        startProtoMask: 0,
        startHooksPlain: false,
        startProcVal: undefined,
        startUpdVal: undefined,
        startPhysVal: undefined,
        startExitTreeVal: undefined,
        startOnExitVal: undefined,
        startDestroyVal: undefined,
        destroyEpoch: 0,
        destroyMode: 0,
        destroyFn: undefined,
        specHooklessReg: null,
        specHotUpd: null,
        specHotPhys: null,
        specHotExit: null,
        specStart: null,
        specDestroy: null,
      };
      classEntries.push(entry);
      classSpecUpdFns.push(null);
      classSpecPhysFns.push(null);
      classSpecExitFns.push(null);
      classByProto.set(proto, entry);
    } else {
      if (entry.factory === null && factory !== null) entry.factory = factory;
      if (entry.className.length === 0 && className.length > 0) entry.className = className;
    }
    if (className.length > 0 && !classByName.has(className)) {
      classByName.set(className, entry);
      rememberClassMru(className, entry);
    }
    configureClassEntryForEpoch(entry, proto, curEpoch);
    return entry;
  }

  function exportClassSpecs(): ExportedClassSpec[] {
    const out: ExportedClassSpec[] = [];
    for (let i = 0; i < classEntries.length; i += 1) {
      const e = classEntries[i];
      if (e.className.length > 0) {
        out.push([
          e.className,
          e.classSlot,
          e.isHookless,
          e.specHooklessReg,
          e.specHotUpd,
          e.specHotExit,
          e.specHotPhys,
        ]);
      }
    }
    return out;
  }

  function queryClassDispatchSpec(className: string): ExportedClassSpec | null {
    const e = findClassByNameFast(className);
    if (e === undefined) return null;
    return [
      e.className,
      e.classSlot,
      e.isHookless,
      e.specHooklessReg,
      e.specHotUpd,
      e.specHotExit,
      e.specHotPhys,
    ];
  }

  function fastHotPhysicsTurn(): unknown {
    const packed = epochArr![5];
    const slotIdx = packed >>> 8;
    const clsSlot = slotIdx < slotClassIds.length ? slotClassIds[slotIdx] : -1;
    if (clsSlot >= 0) {
      const spec = classSpecPhysFns[clsSlot];
      if (spec !== null) return spec();
    }
    return fastSlotTurn();
  }

  function fastHotUpdateTurn(): unknown {
    const packed = epochArr![5];
    const slotIdx = packed >>> 8;
    const clsSlot = slotIdx < slotClassIds.length ? slotClassIds[slotIdx] : -1;
    if (clsSlot >= 0) {
      const spec = classSpecUpdFns[clsSlot];
      if (spec !== null) return spec();
    }
    return fastSlotTurn();
  }

  function fastHotExitTurn(): unknown {
    const packed = epochArr![5];
    const slotIdx = packed >>> 8;
    const clsSlot = slotIdx < slotClassIds.length ? slotClassIds[slotIdx] : -1;
    if (clsSlot >= 0) {
      const spec = classSpecExitFns[clsSlot];
      if (spec !== null) return spec();
    }
    return fastSlotTurn();
  }

  function fastSlotTurn(): unknown {
    directBufferedInTurn = 0;
    epochArr![4] = 0;
    epochArr![7] = 0;
    const packed = epochArr![5];
    const delta = deltaArr![0];
    if (hasDeferredDestroys()) flushDeferred();
    else flushPendingCtrlDbg();
    const slotIdx = packed >>> 8;
    const packedMethodId = packed & 31;
    const methodId = packed & 15;
    const handle = slotHandles[slotIdx];
    const sourcePath = slotSourcePaths[slotIdx];
    if (handle === undefined || sourcePath === undefined) {
      return -201;
    }
    const curEpoch = epochArr![0];
    const epochClean = curEpoch !== 0 && curEpoch === epochArr![1];
    if (
      !(epochClean
        ? curEpoch === dispatchGuardsEpoch
          ? fastDispatchGuardsOk()
          : dispatchGuardsOk(curEpoch)
        : dispatchGuardsOk(curEpoch))
    ) {
      return -2;
    }
    const evType = EV_TYPES[methodId];
    if (dbgEnabled) {
      if (
        pooledState.handle !== handle ||
        pooledState.eventType !== evType ||
        pooledState.sourcePath !== sourcePath
      ) {
        pooledState.eventType = evType;
        pooledState.sourcePath = sourcePath;
        pooledState.handle = handle;
      }
      if (pooledBp.length !== 0) pooledBp.length = 0;
      if (
        epochClean
          ? typeof __godottsxNativeDebugState !== "object" ||
            __godottsxNativeDebugState !== pooledState ||
            protoProbe!.__godottsxNativeDebugState !== undefined
          : root.__godottsxNativeDebugState !== pooledState || !hasOwn(root, "__godottsxNativeDebugState")
      ) {
        root.__godottsxNativeDebugState = pooledState;
      }
    }

    let op: unknown;
    const srec = slotRecords !== null && slotsEnabled() ? slotRecords[slotIdx] : undefined;
    if (srec !== undefined && methodId === 2) {
      const inst = srec.instance;
      const pfn = inst._process;
      if (typeof pfn === "function") {
        if (
          epochClean &&
          curEpoch === dispatchGuardsEpoch &&
          !srec.destroying &&
          (packedMethodId & 16) !== 0 &&
          inst !== null &&
          typeof inst === "object"
        ) {
          const ip = getProto(inst);
          if (
            ip !== null &&
            typeof ip === "object" &&
            typeof isPlainProto === "function" &&
            isPlainProto(inst) &&
            !hasOwn(inst, "_process")
          ) {
            const dp = getOwnDesc(ip, "_process");
            if (dp !== undefined && "value" in dp && dp.value === pfn) {
              srec._jsbUpdClean = curEpoch;
              const ce = getOrCreateClassEntry("", null, ip, curEpoch);
              if (ce !== null && slotIdx < slotClassIds.length) {
                slotClassIds[slotIdx] = ce.classSlot;
              }
            }
          }
        }
        const r = pfn.call(inst, delta);
        op = r === undefined ? 2 : r;
      } else if (pfn === undefined) {
        const ufn = inst.Update;
        if (typeof ufn === "function") {
          if (
            epochClean &&
            curEpoch === dispatchGuardsEpoch &&
            !srec.destroying &&
            (packedMethodId & 16) !== 0 &&
            inst !== null &&
            typeof inst === "object"
          ) {
            const ip = getProto(inst);
            if (
              ip !== null &&
              typeof ip === "object" &&
              typeof isPlainProto === "function" &&
              isPlainProto(inst) &&
              !hasOwn(inst, "_process") &&
              !hasOwn(inst, "Update")
            ) {
              const du = getOwnDesc(ip, "Update");
              if (du !== undefined && "value" in du && du.value === ufn && !("_process" in ip)) {
                srec._jsbUpdClean = curEpoch;
                const ce = getOrCreateClassEntry("", null, ip, curEpoch);
                if (ce !== null && slotIdx < slotClassIds.length) {
                  slotClassIds[slotIdx] = ce.classSlot;
                }
              }
            }
          }
          const r = ufn.call(inst, delta);
          op = r === undefined ? 2 : r;
        } else {
          op = 7;
        }
      } else {
        op = 7;
      }
    } else if (srec !== undefined && methodId === 3) {
      const inst = srec.instance;
      const pfn = inst._physics_process;
      if (typeof pfn === "function") {
        if (
          epochClean &&
          curEpoch === dispatchGuardsEpoch &&
          !srec.destroying &&
          (packedMethodId & 16) !== 0 &&
          inst !== null &&
          typeof inst === "object"
        ) {
          const ip = getProto(inst);
          if (
            ip !== null &&
            typeof ip === "object" &&
            typeof isPlainProto === "function" &&
            isPlainProto(inst) &&
            !hasOwn(inst, "_physics_process")
          ) {
            const dph = getOwnDesc(ip, "_physics_process");
            if (dph !== undefined && "value" in dph && dph.value === pfn) {
              srec._jsbPhysClean = curEpoch;
              const ce = getOrCreateClassEntry("", null, ip, curEpoch);
              if (ce !== null && slotIdx < slotClassIds.length) {
                slotClassIds[slotIdx] = ce.classSlot;
              }
            }
          }
        }
        const r = pfn.call(inst, delta);
        op = r === undefined ? 3 : r;
      } else {
        op = 7;
      }
    } else if (srec !== undefined && methodId === 5 && hasFastTimers) {
      const timers = srec.timers;
      if (timers._jsbPend !== undefined) {
        timers.suspend();
      } else {
        timers._jsbAct = false;
        if (slotFlags !== null && slotIdx < slotFlags.length) {
          slotFlags[slotIdx] = (slotFlags[slotIdx] & ~1) | 2;
        }
      }
      const inst = srec.instance;
      const efn = inst._exit_tree;
      if (typeof efn === "function") {
        if (
          epochClean &&
          curEpoch === dispatchGuardsEpoch &&
          !srec.destroying &&
          (packedMethodId & 16) !== 0 &&
          inst !== null &&
          typeof inst === "object"
        ) {
          const ip = getProto(inst);
          if (
            ip !== null &&
            typeof ip === "object" &&
            typeof isPlainProto === "function" &&
            isPlainProto(inst) &&
            !hasOwn(inst, "_exit_tree")
          ) {
            const de = getOwnDesc(ip, "_exit_tree");
            if (de !== undefined && "value" in de && de.value === efn) {
              srec._jsbExitClean = curEpoch;
              const ce = getOrCreateClassEntry("", null, ip, curEpoch);
              if (ce !== null && slotIdx < slotClassIds.length) {
                slotClassIds[slotIdx] = ce.classSlot;
                if (lexCleanEpoch !== curEpoch) verifyLexCleanOnce(curEpoch);
                if (consoleProtoEpoch !== curEpoch) verifyConsoleProtosOnce(curEpoch);
              }
            }
          }
        }
        const r = efn.call(inst);
        op = r === undefined ? 4 : r;
      } else if (efn === undefined) {
        const ofn = inst.OnExitTree;
        if (typeof ofn === "function") {
          if (
            epochClean &&
            curEpoch === dispatchGuardsEpoch &&
            !srec.destroying &&
            (packedMethodId & 16) !== 0 &&
            inst !== null &&
            typeof inst === "object"
          ) {
            const ip = getProto(inst);
            if (
              ip !== null &&
              typeof ip === "object" &&
              typeof isPlainProto === "function" &&
              isPlainProto(inst) &&
              !hasOwn(inst, "_exit_tree") &&
              !hasOwn(inst, "OnExitTree")
            ) {
              const doDesc = getOwnDesc(ip, "OnExitTree");
              if (doDesc !== undefined && "value" in doDesc && doDesc.value === ofn && !("_exit_tree" in ip)) {
                srec._jsbExitClean = curEpoch;
                const ce = getOrCreateClassEntry("", null, ip, curEpoch);
                if (ce !== null && slotIdx < slotClassIds.length) {
                  slotClassIds[slotIdx] = ce.classSlot;
                  if (lexCleanEpoch !== curEpoch) verifyLexCleanOnce(curEpoch);
                  if (consoleProtoEpoch !== curEpoch) verifyConsoleProtosOnce(curEpoch);
                }
              }
            }
          }
          const r = ofn.call(inst);
          op = r === undefined ? 4 : r;
        } else {
          op = 4;
        }
      } else {
        op = 4;
      }
    } else if (srec !== undefined && methodId === 6 && hasFastTimers) {
      if (srec.destroying) {
        op = 7;
      } else {
        srec.timers._jsbAct = true;
        if (slotFlags !== null && slotIdx < slotFlags.length) {
          slotFlags[slotIdx] &= ~2;
        }
        op = 5;
      }
    } else {
      op = dispVer!(handle, methodId, delta, slotIdx);
    }

    if (epochClean && (packedMethodId & 16) !== 0 && hotConsoleEmptyOk(curEpoch)) {
      if (typeof op === "number" && op >= 1 && op <= 7) {
        let retMask = 16;
        if (directBufferedInTurn !== 0) {
          directBufferedInTurn = 0;
          retMask = 64;
        }
        if (hooklessProtos.length !== 0) {
          fastKeepHookless(curEpoch);
        } else {
          epochArr![4] = 0;
        }
        return op | retMask;
      }
      if (
        typeof op === "object" &&
        op !== null &&
        getProto(op) === promiseProto &&
        promiseProto.then === origPromiseThen &&
        (op as { then?: unknown }).then === origPromiseThen
      ) {
        let w7 = (curEpoch & 0x7fffffff) >>> 0;
        if (directBufferedInTurn !== 0) {
          directBufferedInTurn = 0;
          w7 = (0x80000000 | w7) >>> 0;
        }
        if (hooklessProtos.length !== 0) {
          fastKeepHookless(curEpoch);
        } else {
          epochArr![4] = 0;
        }
        epochArr![7] = w7;
        return op;
      }
    }
    return finishTurnOp(op, methodId, packedMethodId, epochClean);
  }

  function fastTurn(
    eventType: string,
    sourcePath: string,
    handle: string,
    packedMethodId: number,
    delta: number,
    slotIdx: number,
  ): unknown {
    directBufferedInTurn = 0;
    if (epochArr !== null) epochArr[7] = 0;
    if (hasDeferredDestroys()) flushDeferred();
    else flushPendingCtrlDbg();
    const methodId = packedMethodId & 15;
    const curEpoch = epochArr !== null ? epochArr[0] : 0;
    const epochClean = curEpoch !== 0 && curEpoch === epochArr![1];
    if (
      !(epochClean && curEpoch === dispatchGuardsEpoch
        ? fastDispatchGuardsOk()
        : dispatchGuardsOk(curEpoch))
    ) {
      if (epochArr !== null) epochArr[4] = 0;
      return -2;
    }
    if (dbgEnabled) {
      if (
        pooledState.handle !== handle ||
        pooledState.eventType !== eventType ||
        pooledState.sourcePath !== sourcePath
      ) {
        pooledState.eventType = eventType;
        pooledState.sourcePath = sourcePath;
        pooledState.handle = handle;
      }
      if (pooledBp.length !== 0) pooledBp.length = 0;
      if (
        epochClean
          ? lexCleanEpoch === curEpoch
            ? typeof __godottsxNativeDebugState !== "object" ||
              __godottsxNativeDebugState !== pooledState ||
              protoProbe!.__godottsxNativeDebugState !== undefined
            : root.__godottsxNativeDebugState !== pooledState ||
              protoProbe!.__godottsxNativeDebugState !== undefined
          : root.__godottsxNativeDebugState !== pooledState || !hasOwn(root, "__godottsxNativeDebugState")
      ) {
        root.__godottsxNativeDebugState = pooledState;
        if (
          lexCleanEpoch === curEpoch &&
          (typeof __godottsxNativeDebugState !== "object" || __godottsxNativeDebugState !== pooledState)
        ) {
          lexCleanEpoch = 0;
        }
      }
    }
    const op = dispVer!(handle, methodId, delta, slotIdx);
    return finishTurnOp(op, methodId, packedMethodId, epochClean);
  }

  function attachSlowStartThen(
    srec: FastSlotRecord,
    inst: BehaviourInstance,
    slotIdx: number,
    readyOp: unknown,
    hasHotHooks: boolean,
  ): Promise<number> {
    const finishStart = hasHotHooks
      ? function finishHotHookStart(): number {
          srec.started = true;
          if (directBufferedInTurn !== 0) {
            directBufferedInTurn = 0;
            if (epochArr![7] !== 0) epochArr![7] = (0x80000000 | epochArr![7]) >>> 0;
          }
          if (hooklessProtos.length !== 0) {
            const fc = epochArr![0];
            if (fc !== 0 && fc === epochArr![2]) fastKeepHookless(fc);
            else epochArr![4] = 0;
          }
          return 1;
        }
      : function finishMaybeHooklessStart(): number {
          srec.started = true;
          if (
            slotsEnabled() &&
            slotIdx >= 0 &&
            slotIdx < slotFlags!.length &&
            !srec.destroying &&
            typeof inst.Update !== "function" &&
            typeof inst._process !== "function" &&
            typeof inst._physics_process !== "function" &&
            typeof inst._input !== "function" &&
            onHooklessProto(getProto(inst))
          ) {
            const noExit = !hasOwn(inst, "_exit_tree") && !hasOwn(inst, "OnExitTree");
            const noDestroy = !hasOwn(inst, "OnDestroy");
            if (noExit || noDestroy) {
              slotFlags![slotIdx] =
                (slotFlags![slotIdx] & 67) | (noExit ? 4 : 0) | (noDestroy ? 8 : 0);
            }
          }
          if (hooklessProtos.length !== 0) verifyHookless();
          return 1;
        };
    if (
      typeof readyOp === "object" &&
      readyOp !== null &&
      getProto(readyOp) === promiseProto &&
      promiseProto.then === origPromiseThen &&
      (readyOp as { then?: unknown }).then === origPromiseThen
    ) {
      return (readyOp as Promise<unknown>).then(finishStart);
    }
    return Promise.resolve(readyOp).then(finishStart);
  }

  function resolveRegFactorySlow(
    handle: string,
    className: string,
    curEpoch: number,
    verifiedFactories: Record<string, BehaviourFactory>,
    regCached: boolean,
  ): BehaviourFactory | null {
    let factory: BehaviourFactory | undefined;
    if (
      canonicalRegister === null ||
      protoProbe === null ||
      boundHost === null ||
      hostProto === null ||
      typeof __godottsxNativeRegisterInstance !== "function" ||
      __godottsxNativeRegisterInstance !== canonicalRegister ||
      protoProbe.__godottsxNativeRegisterInstance !== undefined ||
      (regCached
        ? boundHost.registerTypedInstance !== stockRegisterTyped ||
          boundHost.factories !== verifiedFactories
        : hasOwn(boundHost, "registerTypedInstance") ||
          !ownEq(hostProto, "registerTypedInstance", stockRegisterTyped) ||
          !ownEq(boundHost, "factories", verifiedFactories)) ||
      !className ||
      !handle
    ) {
      return null;
    }
    if (!regCached) {
      registerGuardsEpoch = curEpoch;
      registerGuardsFactories = verifiedFactories;
      regCls0 = "";
      regFac0 = null;
      regCls1 = "";
      regFac1 = null;
      regCls2 = "";
      regFac2 = null;
      regCls3 = "";
      regFac3 = null;
      nextRegMru = 0;
      verifiedRegFactoryMap.clear();
    } else {
      const mapped = verifiedRegFactoryMap.get(className);
      if (mapped !== undefined && verifiedFactories[className] === mapped && objProto[className] === undefined) {
        return mapped;
      }
    }
    if (!hasOwn(verifiedFactories, className) || typeof (factory = verifiedFactories[className]) !== "function") {
      return null;
    }
    if (getProto(verifiedFactories) === objProto && objProto[className] === undefined) {
      verifiedRegFactoryMap.set(className, factory);
      const slot = nextRegMru & 3;
      nextRegMru += 1;
      if (slot === 0) {
        regCls0 = className;
        regFac0 = factory;
      } else if (slot === 1) {
        regCls1 = className;
        regFac1 = factory;
      } else if (slot === 2) {
        regCls2 = className;
        regFac2 = factory;
      } else {
        regCls3 = className;
        regFac3 = factory;
      }
    }
    return factory;
  }

  function learnHooklessInstanceSlow(
    inst: BehaviourInstance,
    ip: object | null,
    srec: FastSlotRecord,
    slotIdx: number,
    curPost: number,
    className: string,
    factory: BehaviourFactory | null,
  ): number {
    if (inst.Awake === undefined && inst._ready === undefined && inst.Start === undefined) {
      srec.hooklessReady = true;
      if (
        slotsEnabled() &&
        slotIdx >= 0 &&
        slotIdx < slotFlags!.length &&
        typeof inst._process !== "function" &&
        typeof inst.Update !== "function" &&
        typeof inst._physics_process !== "function" &&
        typeof inst._input !== "function" &&
        onHooklessProto(ip)
      ) {
        const noExit =
          (!("_exit_tree" in inst) || !hasOwn(inst, "_exit_tree")) &&
          (!("OnExitTree" in inst) || !hasOwn(inst, "OnExitTree"));
        const noDestroy = !("OnDestroy" in inst) || !hasOwn(inst, "OnDestroy");
        if (noExit || noDestroy) {
          slotFlags![slotIdx] =
            (slotFlags![slotIdx] & 67) | (noExit ? 4 : 0) | (noDestroy ? 8 : 0);
        }
        if (
          noExit &&
          noDestroy &&
          ip !== null &&
          !("Awake" in ip) &&
          !("_ready" in ip) &&
          !("Start" in ip) &&
          !("_process" in ip) &&
          !("Update" in ip) &&
          !("_physics_process" in ip) &&
          !("_input" in ip)
        ) {
          const ce = getOrCreateClassEntry(className, factory, ip, curPost);
          if (ce !== null && slotIdx < slotClassIds.length) {
            slotClassIds[slotIdx] = ce.classSlot;
          }
        }
      }
      return 11;
    }
    return 1;
  }

  function learnHotStartAndCallSlow(
    inst: BehaviourInstance,
    ip: object | null,
    srec: FastSlotRecord,
    slotIdx: number,
    postEpoch: number,
    className: string,
    factory: BehaviourFactory | null,
  ): unknown {
    if (inst.Awake !== undefined) return NO_HOT_START;
    if (ip !== null && typeof ip === "object" && typeof isPlainProto === "function" && isPlainProto(inst)) {
      const ce = getOrCreateClassEntry(className, factory, ip, postEpoch);
      if (ce !== null && slotIdx >= 0 && slotIdx < slotClassIds.length) {
        slotClassIds[slotIdx] = ce.classSlot;
      }
      if (!hasOwn(inst, "_process") && !hasOwn(inst, "Update")) {
        srec._jsbUpdClean = postEpoch;
      }
      if (!hasOwn(inst, "_physics_process")) {
        srec._jsbPhysClean = postEpoch;
      }
      if (!hasOwn(inst, "_exit_tree") && !hasOwn(inst, "OnExitTree")) {
        srec._jsbExitClean = postEpoch;
      }
      if (!hasOwn(inst, "OnDestroy")) {
        srec._jsbDestroyClean = postEpoch;
      }
    }
    const rfn = inst._ready;
    if (typeof rfn === "function") return rfn.call(inst);
    if (rfn === undefined) {
      const sfn = inst.Start;
      if (typeof sfn === "function") return sfn.call(inst);
    }
    return undefined;
  }

  function finishSyncHotStart(inst: BehaviourInstance, srec: FastSlotRecord, slotIdx: number): number {
    srec.started = true;
    if (
      slotsEnabled() &&
      slotIdx >= 0 &&
      slotIdx < slotFlags!.length &&
      !srec.destroying &&
      typeof inst.Update !== "function" &&
      typeof inst._process !== "function" &&
      typeof inst._physics_process !== "function" &&
      typeof inst._input !== "function" &&
      onHooklessProto(getProto(inst))
    ) {
      const noExit =
        (!("_exit_tree" in inst) || !hasOwn(inst, "_exit_tree")) &&
        (!("OnExitTree" in inst) || !hasOwn(inst, "OnExitTree"));
      const noDestroy = !("OnDestroy" in inst) || !hasOwn(inst, "OnDestroy");
      if (noExit || noDestroy) {
        slotFlags![slotIdx] =
          (slotFlags![slotIdx] & 67) | (noExit ? 4 : 0) | (noDestroy ? 8 : 0);
      }
    }
    return 1;
  }

  function finishHooklessRegStartSlow(
    handle: string,
    sourcePath: string,
    eventType: string,
    srec: FastSlotRecord,
    postEpoch: number,
    packedMethodId: number,
    prevDirectBuf: number,
  ): unknown {
    if (
      postEpoch === 0 ||
      postEpoch !== epochArr![1] ||
      !(postEpoch === dispatchGuardsEpoch ? fastDispatchGuardsOk() : dispatchGuardsOk(postEpoch))
    ) {
      if (prevDirectBuf !== 0) directBufferedInTurn = 1;
      epochArr![4] = 0;
      return 256;
    }
    if (dbgEnabled) {
      pooledState.eventType = eventType;
      pooledState.sourcePath = sourcePath;
      pooledState.handle = handle;
      if (pooledBp.length !== 0) pooledBp.length = 0;
      if (
        lexCleanEpoch === postEpoch
          ? typeof __godottsxNativeDebugState !== "object" ||
            __godottsxNativeDebugState !== pooledState ||
            protoProbe!.__godottsxNativeDebugState !== undefined
          : root.__godottsxNativeDebugState !== pooledState ||
            protoProbe!.__godottsxNativeDebugState !== undefined
      ) {
        root.__godottsxNativeDebugState = pooledState;
        if (
          lexCleanEpoch === postEpoch &&
          (typeof __godottsxNativeDebugState !== "object" || __godottsxNativeDebugState !== pooledState)
        ) {
          lexCleanEpoch = 0;
        }
      }
    }
    srec.started = true;
    if (prevDirectBuf !== 0) directBufferedInTurn = 1;
    return finishTurnOp(1, 1, packedMethodId, true);
  }

  function regSlotInstanceSlow(
    handle: string,
    className: string,
    ownerWrapper: unknown,
    slotIdx: number,
    sourcePath: string,
    factory: BehaviourFactory,
  ): number {
    const regCode = regVer!(handle, className, ownerWrapper, slotIdx, factory);
    if (regCode !== 1 && regCode !== 11) {
      return -(100 + (typeof regCode === "number" ? regCode : 0));
    }
    if (slotIdx >= 0 && slotIdx < slotCapacity) {
      slotHandles[slotIdx] = handle;
      slotSourcePaths[slotIdx] = sourcePath;
      const ce = findClassByNameFast(className);
      slotClassIds[slotIdx] = ce !== undefined ? ce.classSlot : -1;
    }
    epochArr![3] = 2;
    return regCode;
  }

  function finishRegStartAsyncOrSlow(
    handle: string,
    srec: FastSlotRecord | undefined,
    inst: BehaviourInstance | undefined,
    slotIdx: number,
    usedHotStart: boolean,
    readyOp: unknown,
    postEpoch: number,
    packedMethodId: number,
    prevDirectBuf: number,
  ): unknown {
    let op: unknown;
    let directStartPromise = false;
    if (usedHotStart && srec !== undefined && inst !== undefined) {
      const hasHotHooks =
        typeof inst.Update === "function" ||
        typeof inst._process === "function" ||
        typeof inst._physics_process === "function" ||
        typeof inst._input === "function";
      if (
        hasHotHooks &&
        (packedMethodId & 16) !== 0 &&
        slotIdx >= 0 &&
        slotIdx < slotCapacity &&
        slotsEnabled() &&
        typeof readyOp === "object" &&
        readyOp !== null &&
        getProto(readyOp) === promiseProto &&
        promiseProto.then === origPromiseThen &&
        (readyOp as { then?: unknown }).then === origPromiseThen
      ) {
        directStartPromise = true;
        op = readyOp;
      } else {
        op = attachSlowStartThen(srec, inst, slotIdx, readyOp, hasHotHooks);
      }
    } else {
      op = dispVer!(handle, 1, 0, slotIdx);
      if (op === undefined) {
        if (prevDirectBuf !== 0) directBufferedInTurn = 1;
        epochArr![4] = 0;
        return 256;
      }
    }
    if ((packedMethodId & 16) !== 0) {
      if (hotConsoleEmptyOk(postEpoch)) {
        const endCur = postEpoch;
        if (op === 1) {
          const hadBuf = directBufferedInTurn;
          directBufferedInTurn = prevDirectBuf;
          if (hooklessProtos.length !== 0) fastKeepHookless(endCur);
          return 1 | (hadBuf !== 0 ? 64 : 16);
        }
        if (
          directStartPromise ||
          (typeof op === "object" &&
            op !== null &&
            getProto(op) === promiseProto &&
            promiseProto.then === origPromiseThen &&
            (op as { then?: unknown }).then === origPromiseThen)
        ) {
          const hadBuf = directBufferedInTurn;
          directBufferedInTurn = prevDirectBuf;
          let w7 = (endCur & 0x7fffffff) >>> 0;
          if (hadBuf !== 0) w7 = (0x80000000 | w7) >>> 0;
          if (hooklessProtos.length !== 0) fastKeepHookless(endCur);
          else epochArr![4] = 0;
          if (directStartPromise) epochArr![3] = 3;
          epochArr![7] = w7;
          return op;
        }
      }
      if (directStartPromise && srec !== undefined && inst !== undefined) {
        op = attachSlowStartThen(srec, inst, slotIdx, readyOp, true);
      }
    }
    if (prevDirectBuf !== 0) directBufferedInTurn = 1;
    return finishTurnOp(op, 1, packedMethodId, true);
  }

  function prepRegStartGuards(
    handle: string,
    className: string,
    verifiedFactories: Record<string, BehaviourFactory>,
  ): BehaviourFactory | number {
    epochArr![7] = 0;
    const curEpoch = epochArr![0];
    if (
      curEpoch === 0 ||
      curEpoch !== epochArr![1] ||
      !(curEpoch === dispatchGuardsEpoch ? fastDispatchGuardsOk() : dispatchGuardsOk(curEpoch))
    ) {
      return -200;
    }
    if (hasDeferredDestroys()) flushDeferred();
    else flushPendingCtrlDbg();
    const regCached =
      registerGuardsEpoch === curEpoch && registerGuardsFactories === verifiedFactories;
    let factory: BehaviourFactory | null = null;
    if (
      !(
        regCached &&
        handle &&
        canonicalRegister !== null &&
        protoProbe !== null &&
        boundHost !== null &&
        (lexCleanEpoch === curEpoch || verifyLexCleanOnce(curEpoch)) &&
        typeof __godottsxNativeRegisterInstance === "function" &&
        __godottsxNativeRegisterInstance === canonicalRegister &&
        protoProbe.__godottsxNativeRegisterInstance === undefined &&
        boundHost.registerTypedInstance === stockRegisterTyped &&
        boundHost.factories === verifiedFactories &&
        ((className === regCls0 &&
          regFac0 !== null &&
          verifiedFactories[className] === regFac0 &&
          objProto[className] === undefined &&
          ((factory = regFac0), true)) ||
          (className === regCls1 &&
            regFac1 !== null &&
            verifiedFactories[className] === regFac1 &&
            objProto[className] === undefined &&
            ((factory = regFac1), true)) ||
          (className === regCls2 &&
            regFac2 !== null &&
            verifiedFactories[className] === regFac2 &&
            objProto[className] === undefined &&
            ((factory = regFac2), true)) ||
          (className === regCls3 &&
            regFac3 !== null &&
            verifiedFactories[className] === regFac3 &&
            objProto[className] === undefined &&
            ((factory = regFac3), true)))
      )
    ) {
      factory = resolveRegFactorySlow(handle, className, curEpoch, verifiedFactories, regCached);
      if (factory === null) return -201;
    }
    return factory!;
  }

  function finishDirectStartPromise(
    readyOp: unknown,
    postEpoch: number,
    prevDirectBuf: number,
  ): unknown {
    if (
      !(
        typeof readyOp === "object" &&
        readyOp !== null &&
        getProto(readyOp) === promiseProto &&
        promiseProto.then === origPromiseThen &&
        (readyOp as { then?: unknown }).then === origPromiseThen &&
        hotConsoleEmptyOk(postEpoch)
      )
    ) {
      return NO_HOT_START;
    }
    const hadBuf = directBufferedInTurn;
    directBufferedInTurn = prevDirectBuf;
    if (hooklessProtos.length !== 0) keepHooklessAfterClean(postEpoch);
    else epochArr![4] = 0;
    epochArr![3] = 3;
    epochArr![7] = (((hadBuf << 31) | (postEpoch & 0x7fffffff)) >>> 0);
    return readyOp;
  }

  function liveHasTickHook(inst: BehaviourInstance): boolean {
    return (
      typeof inst.Update === "function" ||
      typeof inst._process === "function" ||
      typeof inst._physics_process === "function" ||
      typeof inst._input === "function"
    );
  }

  function finishRegStartPostFactory(
    handle: string,
    sourcePath: string,
    eventType: string,
    curEpoch: number,
    packedMethodId: number,
    slotIdx: number,
    prevDirectBuf: number,
    regCode: number,
    srec: FastSlotRecord,
    inst: BehaviourInstance,
    ip: object | null,
    className: string,
    factory: BehaviourFactory,
  ): unknown {
    const postEpoch = epochArr![0];
    if (regCode === 11) {
      if (
        (packedMethodId & 16) !== 0 &&
        postEpoch === curEpoch &&
        postEpoch === epochArr![1] &&
        dispatchGuardsEpoch === postEpoch &&
        fastDispatchGuardsOk() &&
        hotConsoleEmptyOk(postEpoch)
      ) {
        setTurnDbgState(handle, sourcePath, eventType);
        srec.started = true;
        if (
          hooklessProtos.length === 1 &&
          destroyGuardsEpoch === postEpoch &&
          hooklessEpoch === postEpoch &&
          fastDestroyOnlyOk() &&
          (ip === hooklessProto0 ||
            (hooklessProto0!._exit_tree === undefined &&
              hooklessProto0!.OnExitTree === undefined &&
              hooklessProto0!.OnDestroy === undefined))
        ) {
          epochArr![4] = postEpoch;
        } else if (hooklessProtos.length !== 0) {
          updateHooklessLight(postEpoch);
        }
        const hadBuf = directBufferedInTurn;
        directBufferedInTurn = prevDirectBuf;
        return 17 + (hadBuf << 4) + (hadBuf << 5);
      }
      return finishHooklessRegStartSlow(
        handle,
        sourcePath,
        eventType,
        srec,
        postEpoch,
        packedMethodId,
        prevDirectBuf,
      );
    }

    if (
      postEpoch === 0 ||
      postEpoch !== epochArr![1] ||
      !(postEpoch === dispatchGuardsEpoch ? fastDispatchGuardsOk() : dispatchGuardsOk(postEpoch))
    ) {
      if (prevDirectBuf !== 0) directBufferedInTurn = 1;
      epochArr![4] = 0;
      return 256;
    }
    setTurnDbgState(handle, sourcePath, eventType);
    let usedHotStart = false;
    let readyOp: unknown;
    if (
      !srec.started &&
      (slotIdx < 0 || slotIdx >= slotCapacity || slotFlags === null || (slotFlags[slotIdx] & 64) === 0) &&
      inst !== null &&
      typeof inst === "object"
    ) {
      if (ip === null) ip = getProto(inst);
      const ce = ip !== null ? classByProto.get(ip) : undefined;
      if (ce !== undefined && ce.specStart !== null && postEpoch === curEpoch) {
        if (slotIdx >= 0 && slotIdx < slotClassIds.length) {
          slotClassIds[slotIdx] = ce.classSlot;
        }
        readyOp = ce.specStart(inst, srec, postEpoch);
        if (readyOp !== NO_HOT_START) usedHotStart = true;
      }
      if (!usedHotStart) {
        readyOp = learnHotStartAndCallSlow(inst, ip, srec, slotIdx, postEpoch, className, factory);
        if (readyOp !== NO_HOT_START) usedHotStart = true;
      }
    }

    if (!(usedHotStart && readyOp === undefined && (packedMethodId & 16) !== 0)) {
      if (
        usedHotStart &&
        readyOp !== undefined &&
        (packedMethodId & 16) !== 0 &&
        slotIdx >= 0 &&
        slotIdx < slotCapacity &&
        slotsEnabled() &&
        (srec._jsbUpdClean === postEpoch || liveHasTickHook(inst))
      ) {
        const fastProm = finishDirectStartPromise(readyOp, postEpoch, prevDirectBuf);
        if (fastProm !== NO_HOT_START) {
          return fastProm;
        }
      }
      return finishRegStartAsyncOrSlow(
        handle,
        srec,
        inst,
        slotIdx,
        usedHotStart,
        readyOp,
        postEpoch,
        packedMethodId,
        prevDirectBuf,
      );
    }

    finishSyncHotStart(inst, srec, slotIdx);
    const cm = finishSyncConsoleClean(postEpoch, prevDirectBuf);
    if (cm > 0) return 1 | cm;
    if (prevDirectBuf !== 0) directBufferedInTurn = 1;
    return finishTurnOp(1, 1, packedMethodId, true);
  }

  function fastRegisterHookless(
    handle: string,
    className: string,
    ownerWrapper: unknown,
    sourcePath: string,
    verifiedFactories: Record<string, BehaviourFactory>,
  ): unknown {
    const ce = findClassByNameFast(className);
    if (ce !== undefined && ce.specHooklessReg !== null) {
      return ce.specHooklessReg(handle, className, ownerWrapper, sourcePath, verifiedFactories);
    }
    return -202;
  }

  function fastRegisterAndStart(
    handle: string,
    className: string,
    ownerWrapper: unknown,
    sourcePath: string,
    verifiedFactories: Record<string, BehaviourFactory>,
  ): unknown {
    const prevDirectBuf = directBufferedInTurn;
    directBufferedInTurn = 0;
    if (epochArr === null) {
      directBufferedInTurn = prevDirectBuf;
      return -200;
    }
    const factory = prepRegStartGuards(handle, className, verifiedFactories);
    if (typeof factory === "number") {
      directBufferedInTurn = prevDirectBuf;
      return factory;
    }
    const w5 = epochArr[5];
    const packedMethodId = w5 & 31;
    const rawSlot = w5 >>> 5;
    const slotIdx = rawSlot < slotCapacity ? rawSlot : NO_SLOT;
    const eventType = EV_TYPES[1];
    const curEpoch = epochArr[0];
    let regCode: number;
    let srec: FastSlotRecord | undefined;
    let inst: BehaviourInstance | undefined;
    let fastHooklessProtoVerified = false;
    let ce = findClassByNameFast(className);

    if (
      slotIdx >= 0 &&
      slotsEnabled() &&
      slotRecords !== null &&
      hasFastTimers &&
      boundObjRefCtor !== null &&
      boundTimersCtor !== null &&
      boundTimerCfg !== null &&
      trustedRefSym !== null &&
      boundInstances !== null
    ) {
      if (boundInstances.size !== 0 && boundInstances.has(handle)) {
        directBufferedInTurn = prevDirectBuf;
        return -103;
      }
      for (let si = 0; si < maxActiveSlotBound; si += 1) {
        if (slotHandles[si] === handle) {
          directBufferedInTurn = prevDirectBuf;
          return -103;
        }
      }
      if (slotIdx >= maxActiveSlotBound) maxActiveSlotBound = slotIdx + 1;
      const mb = new boundObjRefCtor(ownerWrapper, trustedRefSym);
      const timers = new boundTimersCtor(boundTimerCfg, true, slotIdx);
      try {
        inst = factory(mb, timers);
      } catch (err) {
        timers.suspend();
        throw err;
      }
      srec = makeFastSlotRec(inst, timers, slotIdx);
      slotRecords[slotIdx] = srec;
      slotHandles[slotIdx] = handle;
      slotSourcePaths[slotIdx] = sourcePath;
      epochArr[3] = 2;
      const curPost = epochArr[0];
      const ip = inst !== null && typeof inst === "object" ? getProto(inst) : null;
      if (ce === undefined && ip !== null) {
        ce = classByProto.get(ip);
      }
      if (ce !== undefined) {
        slotClassIds[slotIdx] = ce.classSlot;
      }
      if (
        ce !== undefined &&
        ip === ce.proto &&
        ip !== objProto &&
        curPost === curEpoch &&
        ce.startEpoch === curPost &&
        typeof ce.startFn === "function" &&
        inst.Awake === undefined &&
        (ce.startMode === 1
          ? inst._ready === ce.startFn
          : inst._ready === undefined && inst.Start === ce.startFn)
      ) {
        regCode = 1;
      } else if (
        ce !== undefined &&
        ce.isHookless &&
        ip === ce.proto &&
        ip !== objProto &&
        curPost === curEpoch &&
        ce.hooklessEpoch === curPost &&
        slotsEnabled() &&
        inst.Awake === undefined &&
        inst._ready === undefined &&
        inst.Start === undefined &&
        inst._process === undefined &&
        inst.Update === undefined &&
        inst._physics_process === undefined &&
        inst._input === undefined &&
        inst._exit_tree === undefined &&
        inst.OnExitTree === undefined &&
        inst.OnDestroy === undefined
      ) {
        srec.hooklessReady = true;
        slotFlags![slotIdx] = (slotFlags![slotIdx] & 67) | 12;
        fastHooklessProtoVerified = ip === hooklessProto0;
        regCode = 11;
      } else if (inst !== null && typeof inst === "object" && inst.Start === undefined && inst._ready === undefined && inst.Awake === undefined) {
        regCode = learnHooklessInstanceSlow(inst, ip, srec, slotIdx, curPost, className, factory);
        if (regCode === 11 && ip === hooklessProto0) {
          fastHooklessProtoVerified = true;
        }
      } else {
        regCode = 1;
      }
    } else {
      regCode = regSlotInstanceSlow(handle, className, ownerWrapper, slotIdx, sourcePath, factory);
      if (regCode < 0) {
        directBufferedInTurn = prevDirectBuf;
        return regCode;
      }
      srec = slotIdx >= 0 && slotsEnabled() && slotRecords !== null ? slotRecords[slotIdx] : undefined;
      if (srec !== undefined) {
        if (slotIdx >= maxActiveSlotBound) maxActiveSlotBound = slotIdx + 1;
        inst = srec.instance;
      }
    }

    const postEpoch = epochArr[0];
    if (regCode === 11 && srec !== undefined) {
      if (
        (packedMethodId & 16) !== 0 &&
        postEpoch === curEpoch &&
        postEpoch === epochArr[1] &&
        dispatchGuardsEpoch === postEpoch &&
        fastDispatchGuardsOk() &&
        hotConsoleEmptyOk(postEpoch)
      ) {
        setTurnDbgState(handle, sourcePath, eventType);
        srec.started = true;
        if (
          hooklessProtos.length === 1 &&
          destroyGuardsEpoch === postEpoch &&
          hooklessEpoch === postEpoch &&
          fastDestroyOnlyOk() &&
          (fastHooklessProtoVerified ||
            (hooklessProto0!._exit_tree === undefined &&
              hooklessProto0!.OnExitTree === undefined &&
              hooklessProto0!.OnDestroy === undefined))
        ) {
          epochArr[4] = postEpoch;
        } else if (hooklessProtos.length !== 0) {
          updateHooklessLight(postEpoch);
        }
        const hadBuf = directBufferedInTurn;
        directBufferedInTurn = prevDirectBuf;
        return 17 + (hadBuf << 4) + (hadBuf << 5);
      }
      return finishHooklessRegStartSlow(
        handle,
        sourcePath,
        eventType,
        srec,
        postEpoch,
        packedMethodId,
        prevDirectBuf,
      );
    }

    if (
      postEpoch === 0 ||
      postEpoch !== epochArr[1] ||
      !(postEpoch === dispatchGuardsEpoch ? fastDispatchGuardsOk() : dispatchGuardsOk(postEpoch))
    ) {
      if (prevDirectBuf !== 0) directBufferedInTurn = 1;
      epochArr[4] = 0;
      return 256;
    }
    setTurnDbgState(handle, sourcePath, eventType);
    let usedHotStart = false;
    let readyOp: unknown;
    if (
      srec !== undefined &&
      inst !== undefined &&
      !srec.started &&
      (slotIdx < 0 || slotFlags === null || (slotFlags[slotIdx] & 64) === 0)
    ) {
      const ip2 = inst !== null && typeof inst === "object" ? getProto(inst) : null;
      const startEntry = ce !== undefined ? ce : ip2 !== null ? classByProto.get(ip2) : undefined;
      if (startEntry !== undefined && startEntry.specStart !== null && postEpoch === curEpoch) {
        if (slotIdx >= 0 && slotIdx < slotClassIds.length) {
          slotClassIds[slotIdx] = startEntry.classSlot;
        }
        readyOp = startEntry.specStart(inst, srec, postEpoch);
        if (readyOp !== NO_HOT_START) usedHotStart = true;
      }
      if (!usedHotStart) {
        readyOp = learnHotStartAndCallSlow(inst, ip2, srec, slotIdx, postEpoch, className, factory);
        if (readyOp !== NO_HOT_START) usedHotStart = true;
      }
    }

    if (!(usedHotStart && readyOp === undefined && (packedMethodId & 16) !== 0)) {
      if (
        usedHotStart &&
        srec !== undefined &&
        inst !== undefined &&
        readyOp !== undefined &&
        (packedMethodId & 16) !== 0 &&
        slotIdx >= 0 &&
        slotsEnabled() &&
        (srec._jsbUpdClean === postEpoch || liveHasTickHook(inst))
      ) {
        const fastProm = finishDirectStartPromise(readyOp, postEpoch, prevDirectBuf);
        if (fastProm !== NO_HOT_START) {
          return fastProm;
        }
      }
      return finishRegStartAsyncOrSlow(
        handle,
        srec,
        inst,
        slotIdx,
        usedHotStart,
        readyOp,
        postEpoch,
        packedMethodId,
        prevDirectBuf,
      );
    }

    finishSyncHotStart(inst!, srec!, slotIdx);
    const cm = finishSyncConsoleClean(postEpoch, prevDirectBuf);
    if (cm > 0) return 1 | cm;
    if (prevDirectBuf !== 0) directBufferedInTurn = 1;
    return finishTurnOp(1, 1, packedMethodId, true);
  }

  function fastDestroy(handle: string, slotIdx: number, dbgPacked: number): unknown {
    directBufferedInTurn = 0;
    if (epochArr !== null) epochArr[7] = 0;
    const curEpoch = epochArr !== null ? epochArr[0] : 0;
    const epochClean = curEpoch !== 0 && curEpoch === destroyGuardsEpoch;
    if (!(epochClean ? fastDestroyGuardsOk() : destroyGuardsOk(curEpoch))) {
      destroyGuardsEpoch = 0;
      if (epochArr !== null) epochArr[4] = 0;
      return -2;
    }
    if (dbgPacked !== 0) flushPendingDbg(dbgPacked);
    if (hasDeferredDestroys()) flushDeferred();
    else flushPendingCtrlDbg();
    const validSlot = slotIdx >= 0 && slotIdx < slotCapacity;
    if (!validSlot && maxActiveSlotBound !== 0) syncFastSlotsToBoundInstances();
    if (validSlot) {
      slotHandles[slotIdx] = undefined;
      slotSourcePaths[slotIdx] = undefined;
      slotClassIds[slotIdx] = -1;
      if (slotFlags !== null && slotIdx < slotFlags.length) slotFlags[slotIdx] = 2;
    }
    const op = unregVer!(handle, validSlot ? slotIdx : NO_SLOT);
    if (validSlot && slotRecords !== null) slotRecords[slotIdx] = undefined;
    while (maxActiveSlotBound > 0 && slotHandles[maxActiveSlotBound - 1] === undefined) {
      maxActiveSlotBound -= 1;
    }
    if (typeof op === "number") {
      if ((op === 1 || op === 2) && epochArr !== null) {
        const cs = fastConsoleStatus(2);
        if (cs === 0 || cs === 2) {
          updateHooklessLight(epochArr[0]);
        } else {
          epochArr[4] = 0;
        }
      }
      return op;
    }
    if (epochArr !== null) epochArr[4] = 0;
    if (
      op &&
      typeof op === "object" &&
      getProto(op) === promiseProto &&
      (epochClean
        ? promiseProto.then === origPromiseThen && (op as { then?: unknown }).then === origPromiseThen
        : !hasOwn(op, "then") && ownEq(promiseProto, "then", origPromiseThen))
    ) {
      return op;
    }
    if (op && typeof (op as { then?: unknown }).then === "function") {
      const box = { s: 0, e: "" };
      (op as PromiseLike<unknown>).then(
        function onOk(code: unknown) {
          box.s = typeof code === "number" ? code : 0;
        },
        function onErr(err: unknown) {
          box.s = -1;
          box.e = String((err && (err as { message?: unknown }).message) || err);
        },
      );
      return box;
    }
    return 0;
  }

  function awaitSlotDestroyCleanup(cleanup: unknown, handle: string, inMap: boolean): Promise<unknown> {
    if (!inMap) return Promise.resolve(cleanup);
    return Promise.resolve(cleanup).then(
      function onClean() {
        boundInstances!.delete(handle);
        return 1;
      },
      function onCleanErr(error: unknown) {
        boundInstances!.delete(handle);
        throw error;
      },
    );
  }

  function finishSlotDestroySlow(op: unknown, epochClean: boolean): unknown {
    if (typeof op === "number") {
      if (op === 1 || op === 2) {
        const cs = fastConsoleStatus(2);
        if (cs === 0 || cs === 2) {
          updateHooklessLight(epochArr![0]);
        } else {
          epochArr![4] = 0;
        }
      }
      return op;
    }
    directBufferedInTurn = 0;
    epochArr![4] = 0;
    if (
      op &&
      typeof op === "object" &&
      getProto(op) === promiseProto &&
      (epochClean
        ? promiseProto.then === origPromiseThen && (op as { then?: unknown }).then === origPromiseThen
        : !hasOwn(op, "then") && ownEq(promiseProto, "then", origPromiseThen))
    ) {
      return op;
    }
    if (op && typeof (op as { then?: unknown }).then === "function") {
      const box = { s: 0, e: "" };
      (op as PromiseLike<unknown>).then(
        function onOk(code: unknown) {
          box.s = typeof code === "number" ? code : 0;
        },
        function onErr(err: unknown) {
          box.s = -1;
          box.e = String((err && (err as { message?: unknown }).message) || err);
        },
      );
      return box;
    }
    return 0;
  }

  function prepSlotDestroyGuards(): number {
    directBufferedInTurn = 0;
    epochArr![7] = 0;
    const slotIdx = epochArr![5];
    const curEpoch = epochArr![0];
    const epochClean = curEpoch !== 0 && curEpoch === destroyGuardsEpoch;
    if (!(epochClean ? fastDestroyGuardsOk() : destroyGuardsOk(curEpoch))) {
      destroyGuardsEpoch = 0;
      epochArr![4] = 0;
      return -2;
    }
    if (hasDeferredDestroys()) flushDeferred();
    else flushPendingCtrlDbg();
    if (slotHandles[slotIdx] === undefined) {
      return -201;
    }
    return slotIdx;
  }

  function fastSlotDestroy(): unknown {
    directBufferedInTurn = 0;
    epochArr![7] = 0;
    const slotIdx = epochArr![5];
    const curEpoch = epochArr![0];
    const epochClean = curEpoch !== 0 && curEpoch === destroyGuardsEpoch;
    if (
      !(epochClean
        ? (lexCleanEpoch === curEpoch || verifyLexCleanOnce(curEpoch)) &&
          protoProbe !== null &&
          boundHost !== null &&
          boundInstances !== null &&
          stockUnregisterNative !== null &&
          canonicalUnregister !== null &&
          canonicalUnregisterByHandle !== null &&
          typeof globalThis === "object" &&
          (globalThis as unknown) === root &&
          protoProbe.globalThis === undefined &&
          typeof __godottsxNativeBehaviourHost === "object" &&
          __godottsxNativeBehaviourHost === boundHost &&
          protoProbe.__godottsxNativeBehaviourHost === undefined &&
          typeof __godottsxNativeUnregisterInstance === "function" &&
          __godottsxNativeUnregisterInstance === canonicalUnregister &&
          protoProbe.__godottsxNativeUnregisterInstance === undefined &&
          typeof __godottsxNativeUnregisterInstanceByHandle === "function" &&
          __godottsxNativeUnregisterInstanceByHandle === canonicalUnregisterByHandle &&
          protoProbe.__godottsxNativeUnregisterInstanceByHandle === undefined &&
          boundHost.unregisterTypedInstance === stockUnregisterTyped &&
          boundHost.unregisterNativeTypedInstance === stockUnregisterNative &&
          (stockUnregisterNative as unknown as { call: unknown }).call === stockCall &&
          boundHost.instances === boundInstances &&
          promiseProto.then === origPromiseThen &&
          boundInstances.get === stockMapGet &&
          boundInstances.has === stockMapHas &&
          boundInstances.set === stockMapSet &&
          boundInstances.delete === stockMapDelete &&
          emptyArr.__godottsxBackendTypedObjectRef === undefined &&
          emptyArr.toJSON === undefined
        : destroyGuardsOk(curEpoch))
    ) {
      destroyGuardsEpoch = 0;
      epochArr![4] = 0;
      return -2;
    }
    if (hasDeferredDestroys()) flushDeferred();
    else flushPendingCtrlDbg();
    const handle = slotHandles[slotIdx];
    if (handle === undefined) {
      return -201;
    }
    const clsSlot = slotIdx < slotClassIds.length ? slotClassIds[slotIdx] : -1;
    slotHandles[slotIdx] = undefined;
    slotSourcePaths[slotIdx] = undefined;
    if (slotIdx < slotClassIds.length) slotClassIds[slotIdx] = -1;

    let op: unknown;
    const srec =
      slotRecords !== null && slotsEnabled() && hasFastTimers ? slotRecords[slotIdx] : undefined;
    if (srec !== undefined) {
      slotRecords![slotIdx] = undefined;
      if (slotFlags !== null && slotIdx < slotFlags.length) slotFlags[slotIdx] = 2;
      if (slotIdx + 1 >= maxActiveSlotBound) {
        while (maxActiveSlotBound > 0 && slotHandles[maxActiveSlotBound - 1] === undefined) {
          maxActiveSlotBound -= 1;
        }
      }
      if (srec.destroying) {
        op = 2;
      } else {
        srec.destroying = true;
        srec.slotIdx = NO_SLOT;
        const wasMapped = srec.inMap === true;
        try {
          const timers = srec.timers;
          if (timers._jsbPend !== undefined) {
            timers.suspend();
          } else {
            timers._jsbAct = false;
          }
          const inst = srec.instance;
          let cleanup: unknown;
          const ce = clsSlot >= 0 ? classEntries[clsSlot] : undefined;
          if (
            epochClean &&
            ce !== undefined &&
            ce.destroyEpoch === curEpoch &&
            srec._jsbDestroyClean === curEpoch &&
            ce.specDestroy !== null
          ) {
            cleanup = ce.specDestroy(inst);
          } else {
            cleanup = inst.OnDestroy?.();
          }
          if (cleanup === undefined) {
            if (wasMapped) boundInstances!.delete(handle);
            op = 1;
          } else {
            op = awaitSlotDestroyCleanup(cleanup, handle, wasMapped);
          }
        } catch (error) {
          if (wasMapped) boundInstances!.delete(handle);
          throw error;
        }
      }
    } else {
      if (slotFlags !== null && slotIdx < slotFlags.length) slotFlags[slotIdx] = 2;
      op = unregVer!(handle, slotIdx);
      if (slotRecords !== null) slotRecords[slotIdx] = undefined;
      if (slotIdx + 1 >= maxActiveSlotBound) {
        while (maxActiveSlotBound > 0 && slotHandles[maxActiveSlotBound - 1] === undefined) {
          maxActiveSlotBound -= 1;
        }
      }
    }

    if (
      (op === 1 || op === 2) &&
      epochClean &&
      (maxActiveSlotBound === 0
        ? hotConsoleEmptyOk(curEpoch) && ((directBufferedInTurn = 0), (epochArr![4] = 0), true)
        : finishSyncConsoleClean(curEpoch, 0) > 0)
    ) {
      const needArm = dsWarmArmed === 0;
      if (needArm) {
        dsWarmArmed = 1;
      }
      for (let w = 0; w < dsWarmIters; w += 1) {
        if (w === 3999) dsWarmIters = 0;
      }
      if (needArm) {
        dsWarmIters = 4000;
      }
      return op;
    }
    return finishSlotDestroySlow(op, epochClean);
  }

  function bindHostMeta(host: BoundHostObject, meta: FastHostMeta): ExportedClassSpec[] {
    boundHost = host;
    hostProto = meta.hostPrototype as Record<string, unknown>;
    boundInstances = meta.instances;
    fnProto = meta.lifecycleFunctionPrototype;
    stockCall = meta.stockLifecycleCall;
    mapProto = meta.lifecycleMapPrototype;
    stockMapGet = meta.stockLifecycleMapGet;
    stockMapHas = meta.stockLifecycleMapHas;
    stockMapSet = meta.stockLifecycleMapSet;
    stockMapDelete = meta.stockLifecycleMapDelete;
    stockTypedLifecycle = meta.stockTypedLifecycle;
    stockNativeTypedLifecycle = meta.stockNativeTypedLifecycle;
    stockRegisterTyped = meta.stockRegisterTypedInstance;
    stockResumeTyped = meta.stockResumeTypedInstance;
    stockUnregisterTyped = meta.stockUnregisterTypedInstance;
    stockUnregisterNative = meta.stockUnregisterNativeTypedInstance;
    regVer = meta.registerVerified;
    dispVer = meta.dispatchVerified;
    unregVer = meta.unregisterVerified;
    boundObjRefCtor = typeof meta.objectRefCtor === "function" ? meta.objectRefCtor : null;
    boundTimersCtor = typeof meta.timersCtor === "function" ? meta.timersCtor : null;
    boundTimerCfg = meta.timerHostConfig || null;
    trustedRefSym = typeof meta.trustedNativeRef === "symbol" ? meta.trustedNativeRef : null;
    hasFastTimers = meta.fastTimersV1 === true;
    hostUpdateSlotFlags = typeof meta.updateSlotFlags === "function" ? meta.updateSlotFlags : null;

    lexCleanEpoch = 0;
    dispatchGuardsEpoch = 0;
    destroyGuardsEpoch = 0;
    hooklessEpoch = 0;
    registerGuardsEpoch = 0;
    registerGuardsFactories = null;
    regCls0 = "";
    regFac0 = null;
    regCls1 = "";
    regFac1 = null;
    regCls2 = "";
    regFac2 = null;
    regCls3 = "";
    regFac3 = null;
    nextRegMru = 0;
    verifiedRegFactoryMap.clear();
    clearHotProtoCaches();
    hooklessProtos.length = 0;
    hooklessProto0 = null;
    if (slotCtrl !== null) slotCtrl[1] = 0;

    slotRecords = null;
    if (slotFlags !== null && typeof meta.bindSlotFlags === "function") {
      const sr = meta.bindSlotFlags(slotFlags, onHooklessProto, slotHandles, slotCtrl);
      slotRecords = Array.isArray(sr) ? sr : null;
    }

    if (epochArr !== null) {
      const cur = epochArr[0];
      if (cur !== 0 && dispatchGuardsOk(cur)) {
        destroyGuardsOk(cur);
        const saved1 = epochArr[1];
        const saved2 = epochArr[2];
        const saved3 = epochArr[3];
        const saved4 = epochArr[4];
        const saved5 = epochArr[5];
        const saved6 = epochArr[6];
        const saved7 = epochArr[7];
        const savedBuf = directBufferedInTurn;
        const savedH = slotHandles[0];
        const savedS = slotSourcePaths[0];
        const savedCls0 = slotClassIds[0];
        const savedFlag0 = slotFlags !== null ? slotFlags[0] : 0;
        const savedSlotRec0 = slotRecords !== null ? slotRecords[0] : undefined;
        const savedPH = pooledState.handle;
        const savedPS = pooledState.sourcePath;
        const savedPE = pooledState.eventType;
        const hasInitDbg = dbgEnabled && hasOwn(root, "__godottsxNativeDebugState");
        const savedDbg = hasInitDbg ? root.__godottsxNativeDebugState : undefined;
        const savedLex = lexCleanEpoch;

        let warmCls = "";
        let warmCls2 = "";
        const fd = getOwnDesc(boundHost, "factories");
        const facs = (fd !== undefined && "value" in fd ? fd.value : null) as Record<
          string,
          BehaviourFactory
        > | null;
        if (facs !== null && typeof facs === "object" && getProto(facs) === objProto) {
          for (const fk in facs) {
            if (hasOwn(facs, fk)) {
              const fn = facs[fk];
              if (typeof fn === "function") {
                if (warmCls === "") warmCls = fk;
                else if (warmCls2 === "") warmCls2 = fk;
                if (slotsEnabled()) {
                  const pd = getOwnDesc(fn, "_jsbProto");
                  const p = pd !== undefined && "value" in pd ? pd.value : null;
                  if (
                    p !== null &&
                    typeof p === "object" &&
                    typeof isPlainProto === "function" &&
                    isPlainProto(p)
                  ) {
                    getOrCreateClassEntry(fk, fn, p, cur);
                  }
                }
              }
            }
          }
        }
        if (hooklessProtos.length !== 0) checkHooklessProtos(cur);
        epochArr[1] = cur;
        const warmUpdPacked = (0 << 8) | 18;
        const warmExitPacked = (0 << 8) | 21;
        let warmedRing = false;
        try {
          if (hasInitDbg) {
            root.__godottsxNativeDebugState = pooledState;
            for (let w = 0; w < 600; w += 1) {
              const wh = w < 8 && (w & 1) === 1 ? "__w1" : "__w0";
              slotHandles[0] = wh;
              slotSourcePaths[0] = "__s0";
              epochArr[5] = warmUpdPacked;
              checkHotUpdTurn(cur, warmUpdPacked);
              epochArr[5] = warmExitPacked;
              checkHotExitTurn(cur, warmExitPacked);
              prepHotTurnDbg(0, EV_UPD);
              epochArr[5] = 0;
              prepSlotDestroyGuards();
              if (warmCls !== "" && facs !== null) {
                prepRegStartGuards(wh, (w & 1) === 0 || warmCls2 === "" ? warmCls : warmCls2, facs);
              }
            }
          } else {
            for (let w = 0; w < 600; w += 1) {
              fastDispatchGuardsOk();
              fastDestroyGuardsOk();
            }
          }
          if (
            verifiedConsoleArr !== null &&
            verifiedConsoleArr.length === 0 &&
            jsRingHead === 0 &&
            jsRingCount === 0 &&
            (consoleProtoEpoch === cur || verifyConsoleProtosOnce(cur))
          ) {
            epochArr[2] = cur;
            const warmLogObj = { ball: { name: "b", className: "R", typedClassId: 1 } };
            const warmTs = 1795480000000.5;
            if (
              hotConsoleEmptyOk(cur) &&
              fastLog2Direct("__w", warmLogObj, warmTs, undefined) &&
              verifiedConsoleArr.length === 0
            ) {
              warmedRing = true;
              const resetWarmRing = function resetRing(): void {
                jsRingHead = 0;
                jsRingCount = 0;
                directBufferedInTurn = 0;
              };
              resetWarmRing();
              for (let w = 0; w < 600; w += 1) {
                hotConsoleEmptyOk(cur);
                finishHotTurnSync(cur, 0);
                finishHotTurnPromise(RESOLVED_UNDEF, cur, 0);
                finishSyncConsoleClean(cur, 0);
                finishDirectStartPromise(RESOLVED_UNDEF, cur, 0);
                if (hooklessProtos.length !== 0) verifyHookless();
                fastLog2Direct("__w", warmLogObj, warmTs, undefined);
                fastLog2Direct("__w", "s", warmTs, undefined);
                resetWarmRing();
              }
              const bctx = root.__godottsxNativeBehaviourContext as
                | { __jsbWarm?: (fn: () => void) => void }
                | null
                | undefined;
              const warmRec = bctx !== null && typeof bctx === "object" ? bctx.__jsbWarm : undefined;
              if (typeof warmRec === "function") {
                warmRec(resetWarmRing);
              }
              if (hasInitDbg && slotRecords !== null && slotsEnabled() && slotCtrl !== null) {
                const sc3 = slotCtrl[3];
                const sc8 = slotCtrl[8];
                try {
                  for (let w = 0; w < 450; w += 1) {
                    slotHandles[0] = undefined;
                    slotSourcePaths[0] = undefined;
                    slotRecords[0] = undefined;
                    slotCtrl[3] = 1;
                    slotCtrl[8] = 0;
                    flushDeferred(0);
                  }
                } finally {
                  slotCtrl[3] = sc3;
                  slotCtrl[8] = sc8;
                  defTierState = 2;
                }
              }
            }
          }
        } finally {
          if (warmedRing) {
            for (let ri = 0; ri < 4; ri += 1) {
              jsRingLv[ri] = undefined;
              jsRingMsg[ri] = undefined;
              jsRingTs[ri] = 0;
              jsRingVals[ri] = undefined;
              jsRingVal2[ri] = NO_VAL2;
            }
            jsRingHead = 0;
            jsRingCount = 0;
          }
          if (hasInitDbg) {
            root.__godottsxNativeDebugState = savedDbg;
          }
          lexCleanEpoch = savedLex;
          registerGuardsEpoch = 0;
          registerGuardsFactories = null;
          regCls0 = "";
          regFac0 = null;
          regCls1 = "";
          regFac1 = null;
          regCls2 = "";
          regFac2 = null;
          regCls3 = "";
          regFac3 = null;
          nextRegMru = 0;
          verifiedRegFactoryMap.clear();
          if (slotRecords !== null) slotRecords[0] = savedSlotRec0;
          if (slotFlags !== null) slotFlags[0] = savedFlag0;
          slotHandles[0] = savedH;
          slotSourcePaths[0] = savedS;
          slotClassIds[0] = savedCls0;
          pooledState.handle = savedPH;
          pooledState.sourcePath = savedPS;
          pooledState.eventType = savedPE;
          directBufferedInTurn = savedBuf;
          epochArr[1] = saved1;
          epochArr[2] = saved2;
          epochArr[3] = saved3;
          epochArr[4] = saved4;
          epochArr[5] = saved5;
          epochArr[6] = saved6;
          epochArr[7] = saved7;
        }
      }
    }
    return exportClassSpecs();
  }

  return [
    bindHostMeta,
    fastTurn,
    canFastRegister,
    fastRegister,
    fastDestroy,
    bindConsoleArray,
    fastConsoleDrain,
    fastRegisterAndStart,
    drainBox,
    flushDeferred,
    bindConsoleGetVals,
    verifyHookless,
    fastSlotTurn,
    flushJsConsoleRingChunk,
    fastSlotDestroy,
    postAsyncConsoleStatus,
    fastConsolePush,
    fastLog2Direct,
    fastHotUpdateTurn,
    fastHotExitTurn,
    fastRegisterHookless,
    growSlotFlags,
    queryClassDispatchSpec,
    fastHotPhysicsTurn,
  ];
});
