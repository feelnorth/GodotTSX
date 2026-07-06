import { setGodotRuntimeBridge } from "./godot-runtime-context.js";

export type TypedObjectHandle = number | string;
export type GodotVariant = unknown;
export type TypedSignalCallback = (...args: any[]) => unknown;
export type GodotCallableFunction = (...args: readonly GodotVariant[]) => GodotVariant | void;
export type TypedSignalArgumentNormalizer = (value: GodotVariant) => GodotVariant;
export interface TypedSignalEventPayload {
  readonly callbackId?: unknown;
  readonly signalName?: unknown;
  readonly args?: readonly GodotVariant[] | unknown;
}
export interface TypedCallableEventPayload {
  readonly callbackId?: unknown;
  readonly args?: readonly GodotVariant[] | unknown;
}
export type GodotTypedValue =
  | null
  | undefined
  | boolean
  | number
  | string
  | Vector2
  | Vector3
  | Color
  | TypedGodotObject
  | NativeTypedGodotObject
  | GodotVariant;

export interface NativeTypedGodotObject {
  [member: string]: any;
  objectHandle?: TypedObjectHandle;
  handle?: TypedObjectHandle;
  typedObjectHandle?: TypedObjectHandle;
  getInstanceId?(): number;
  hasSignal?(signal: string): boolean;
  getNode?(path: string): GodotVariant;
  addChild?(node: GodotTypedValue, forceReadableName?: boolean, internal?: GodotTypedValue): GodotVariant;
  removeChild?(node: GodotTypedValue): GodotVariant;
  queueFree?(): GodotVariant;
  applyCentralImpulse?(impulse: GodotTypedValue): GodotVariant;
  instantiate?(editState?: GodotTypedValue): GodotVariant;
  getName?(): string;
  setName?(name: string): GodotVariant;
  getPosition?(): Vector3 | GodotVariant;
  setPosition?(position: GodotTypedValue): GodotVariant;
  getMass?(): number;
  setMass?(mass: number): GodotVariant;
  getFreeze?(): boolean;
  setFreeze?(freeze: boolean): GodotVariant;
  getLinearVelocity?(): Vector3 | GodotVariant;
  setLinearVelocity?(linearVelocity: GodotTypedValue): GodotVariant;
  getResourcePath?(): string;
  setResourcePath?(resourcePath: string): GodotVariant;
  name?: string;
  position?: Vector3 | GodotVariant;
  mass?: number;
  freeze?: boolean;
  linearVelocity?: Vector3 | GodotVariant;
  resourcePath?: string;
  call(methodId: number, ...args: readonly GodotTypedValue[]): GodotVariant;
  getProperty?(propertyId: number): GodotVariant;
  setProperty?(propertyId: number, value: GodotTypedValue): GodotVariant;
  connectSignal?(signalId: number, callbackId: string): GodotVariant;
}

export interface NativeTypedBindingBridge {
  readonly directNativeObjectInstances?: boolean;
  wrapTypedObject(classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject;
  constructObject(classId: number, className: string): NativeTypedGodotObject;
  freeObject(objectHandle: TypedObjectHandle): void;
  queueFreeObject(objectHandle: TypedObjectHandle): void;
  callTypedMethod(
    classId: number,
    objectHandle: TypedObjectHandle,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant;
  getTypedProperty(classId: number, objectHandle: TypedObjectHandle, propertyId: number): GodotVariant;
  setTypedProperty(
    classId: number,
    objectHandle: TypedObjectHandle,
    propertyId: number,
    value: GodotTypedValue,
  ): GodotVariant;
  connectTypedSignal(
    classId: number,
    objectHandle: TypedObjectHandle,
    signalId: number,
    callbackId: string,
  ): GodotVariant;
  callSingletonTypedMethod(classId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
  callUtilityFunction(functionId: number, args: readonly GodotTypedValue[]): GodotVariant;
}

export interface GodotBridgeLike {
  call<TValue = GodotVariant>(op: string, params: Record<string, GodotVariant>): TValue | Promise<TValue>;
}

export interface GodotBridgeTypedBindingOptions {
  readonly singletonTargets?: Readonly<Record<number, string>>;
}

export interface TypedGodotObjectConstructor<T extends TypedGodotObject> {
  readonly prototype: T;
  readonly typedClassId: number;
}

type TypedGodotObjectRuntimeConstructor<T extends TypedGodotObject> = new (
  objectHandle?: TypedObjectHandle | NativeTypedGodotObject,
  classId?: number,
) => T;

function constructTypedGodotObject<T extends TypedGodotObject>(
  ctor: TypedGodotObjectConstructor<T>,
  objectHandle?: TypedObjectHandle | NativeTypedGodotObject,
  classId?: number,
): T {
  return new (ctor as unknown as TypedGodotObjectRuntimeConstructor<T>)(objectHandle, classId);
}

const typedSignalObjectConstructors = new Map<number, TypedGodotObjectConstructor<TypedGodotObject>>();

export function registerTypedSignalObjectConstructors(
  constructors: readonly TypedGodotObjectConstructor<TypedGodotObject>[],
): void {
  for (const ctor of constructors) {
    if (typeof ctor?.typedClassId === "number") {
      typedSignalObjectConstructors.set(ctor.typedClassId, ctor);
    }
  }
}

export class Vector3 {
  readonly __godotType = "Vector3";

  constructor(
    public readonly x: number,
    public readonly y: number,
    public readonly z: number,
  ) {}

  toTypedBuffer(target: Float64Array, offset: number): void {
    target[offset] = this.x;
    target[offset + 1] = this.y;
    target[offset + 2] = this.z;
  }

  toArray(): [number, number, number] {
    return [this.x, this.y, this.z];
  }

  toGodotVariant(): { readonly __godotType: "Vector3"; readonly x: number; readonly y: number; readonly z: number } {
    return { __godotType: "Vector3", x: this.x, y: this.y, z: this.z };
  }
}

export class Vector2 {
  readonly __godotType = "Vector2";

  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}

  toTypedBuffer(target: Float64Array, offset: number): void {
    target[offset] = this.x;
    target[offset + 1] = this.y;
  }

  toArray(): [number, number] {
    return [this.x, this.y];
  }

  toGodotVariant(): { readonly __godotType: "Vector2"; readonly x: number; readonly y: number } {
    return { __godotType: "Vector2", x: this.x, y: this.y };
  }
}

export class Color {
  readonly __godotType = "Color";

  constructor(
    public readonly r: number,
    public readonly g: number,
    public readonly b: number,
    public readonly a: number = 1,
  ) {}

  toTypedBuffer(target: Float64Array, offset: number): void {
    target[offset] = this.r;
    target[offset + 1] = this.g;
    target[offset + 2] = this.b;
    target[offset + 3] = this.a;
  }

  toArray(): [number, number, number, number] {
    return [this.r, this.g, this.b, this.a];
  }

  toGodotVariant(): {
    readonly __godotType: "Color";
    readonly r: number;
    readonly g: number;
    readonly b: number;
    readonly a: number;
  } {
    return { __godotType: "Color", r: this.r, g: this.g, b: this.b, a: this.a };
  }
}

function isNativeTypedGodotObject(value: unknown): value is NativeTypedGodotObject {
  return value !== null && typeof value === "object" && typeof (value as { call?: unknown }).call === "function";
}

export function isDirectNativeTypedGodotObject(value: unknown): value is NativeTypedGodotObject {
  return isNativeTypedGodotObject(value) && typeof value.getInstanceId === "function";
}

function isGodotVariantRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function hasGodotVariantEncoder(value: unknown): value is { toGodotVariant(): GodotVariant } {
  return value !== null && typeof value === "object" && typeof (value as { toGodotVariant?: unknown }).toGodotVariant === "function";
}

export function normalizeTypedSignalVector2(value: GodotVariant): GodotVariant {
  if (value instanceof Vector2) {
    return value;
  }
  if (!isGodotVariantRecord(value) || value.__godotType !== "Vector2") {
    return value;
  }
  if (typeof value.x !== "number" || typeof value.y !== "number") {
    return value;
  }
  return new Vector2(value.x, value.y);
}

export function normalizeTypedSignalVector3(value: GodotVariant): GodotVariant {
  if (value instanceof Vector3) {
    return value;
  }
  if (!isGodotVariantRecord(value) || value.__godotType !== "Vector3") {
    return value;
  }
  if (typeof value.x !== "number" || typeof value.y !== "number" || typeof value.z !== "number") {
    return value;
  }
  return new Vector3(value.x, value.y, value.z);
}

export function normalizeTypedSignalColor(value: GodotVariant): GodotVariant {
  if (value instanceof Color) {
    return value;
  }
  if (!isGodotVariantRecord(value) || value.__godotType !== "Color") {
    return value;
  }
  if (typeof value.r !== "number" || typeof value.g !== "number" || typeof value.b !== "number") {
    return value;
  }
  return new Color(value.r, value.g, value.b, typeof value.a === "number" ? value.a : 1);
}

function readTypedObjectHandle(value: unknown): TypedObjectHandle | undefined {
  if (value === null || typeof value !== "object") {
    return undefined;
  }
  const record = value as { handle?: unknown; objectHandle?: unknown; typedObjectHandle?: unknown };
  for (const candidate of [record.objectHandle, record.typedObjectHandle, record.handle]) {
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      return candidate;
    }
    if (typeof candidate === "string" && candidate.length > 0) {
      return candidate;
    }
  }
  return undefined;
}

function readTypedClassId(value: unknown): number | undefined {
  if (value === null || typeof value !== "object") {
    return undefined;
  }
  const record = value as { typedClassId?: unknown; classId?: unknown };
  for (const candidate of [record.typedClassId, record.classId]) {
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function normalizeTypedSignalPayloadValue(
  value: GodotVariant,
  wrapObject: (ctor: TypedGodotObjectConstructor<TypedGodotObject>, value: GodotVariant) => TypedGodotObject,
  normalizedContainers: WeakMap<object, GodotVariant>,
): GodotVariant {
  if (value instanceof Vector2 || value instanceof Vector3 || value instanceof Color || value instanceof TypedGodotObject) {
    return value;
  }

  const vector2 = normalizeTypedSignalVector2(value);
  if (vector2 !== value) {
    return vector2;
  }
  const vector3 = normalizeTypedSignalVector3(value);
  if (vector3 !== value) {
    return vector3;
  }
  const color = normalizeTypedSignalColor(value);
  if (color !== value) {
    return color;
  }

  if (isGodotVariantRecord(value) && value.__godotType === "TypedObjectRef") {
    const typedClassId = readTypedClassId(value);
    const ctor = typedClassId === undefined ? undefined : typedSignalObjectConstructors.get(typedClassId);
    if (ctor) {
      return wrapObject(ctor, value);
    }
  }

  if (Array.isArray(value)) {
    const cached = normalizedContainers.get(value);
    if (cached !== undefined) {
      return cached;
    }
    const normalized: GodotVariant[] = [];
    normalizedContainers.set(value, normalized);
    let changed = false;
    for (const item of value) {
      const next = normalizeTypedSignalPayloadValue(item, wrapObject, normalizedContainers);
      changed = changed || next !== item;
      normalized.push(next);
    }
    if (!changed) {
      normalizedContainers.set(value, value);
    }
    return changed ? normalized : value;
  }

  if (isGodotVariantRecord(value)) {
    const cached = normalizedContainers.get(value);
    if (cached !== undefined) {
      return cached;
    }
    const normalized: Record<string, GodotVariant> = {};
    normalizedContainers.set(value, normalized);
    let changed = false;
    for (const [key, item] of Object.entries(value)) {
      const next = normalizeTypedSignalPayloadValue(item, wrapObject, normalizedContainers);
      changed = changed || next !== item;
      normalized[key] = next;
    }
    if (!changed) {
      normalizedContainers.set(value, value);
    }
    return changed ? normalized : value;
  }

  return value;
}

const typedSignalCallbacks = new Map<string, TypedSignalCallback>();
let nextTypedSignalCallbackId = 1;
const typedCallableCallbacks = new Map<string, GodotCallableFunction>();
let nextTypedCallableCallbackId = 1;

function wrapTypedSignalCallback(
  callback: TypedSignalCallback,
  argumentNormalizers?: readonly (TypedSignalArgumentNormalizer | undefined)[],
): TypedSignalCallback {
  if (!argumentNormalizers?.some((normalizer) => typeof normalizer === "function")) {
    return callback;
  }
  return (...args: readonly GodotVariant[]) => {
    const normalizedArgs = args.map((arg, index) => {
      const normalizer = argumentNormalizers[index];
      return typeof normalizer === "function" ? normalizer(arg) : arg;
    });
    return callback(...normalizedArgs);
  };
}

export function registerTypedSignalCallback(
  callback: TypedSignalCallback,
  argumentNormalizers?: readonly (TypedSignalArgumentNormalizer | undefined)[],
): string {
  const callbackId = `jsb_signal_cb_${nextTypedSignalCallbackId++}`;
  typedSignalCallbacks.set(callbackId, wrapTypedSignalCallback(callback, argumentNormalizers));
  return callbackId;
}

export function unregisterTypedSignalCallback(callbackId: string): boolean {
  return typedSignalCallbacks.delete(callbackId);
}

export function dispatchTypedSignalCallback(payload: TypedSignalEventPayload): boolean {
  const callbackId = typeof payload.callbackId === "string" ? payload.callbackId : "";
  const callback = typedSignalCallbacks.get(callbackId);
  if (typeof callback !== "function") {
    return false;
  }
  const args = Array.isArray(payload.args) ? payload.args : [];
  callback(...args);
  return true;
}

export function registerTypedCallableCallback(callback: GodotCallableFunction): string {
  if (typeof callback !== "function") {
    throw new Error("JSB_TYPE_MISMATCH: typed callable callback requires a function.");
  }
  const callbackId = `jsb_callable_cb_${nextTypedCallableCallbackId++}`;
  typedCallableCallbacks.set(callbackId, callback);
  return callbackId;
}

export function unregisterTypedCallableCallback(callbackId: string): boolean {
  return typedCallableCallbacks.delete(callbackId);
}

export function dispatchTypedCallableCallback(payload: TypedCallableEventPayload): GodotVariant | false {
  const callbackId = typeof payload.callbackId === "string" ? payload.callbackId : "";
  const callback = typedCallableCallbacks.get(callbackId);
  if (typeof callback !== "function") {
    return false;
  }
  const args = Array.isArray(payload.args) ? payload.args : [];
  return callback(...args);
}

function toTypedSignalCallbackId(
  callback: string | TypedSignalCallback,
  argumentNormalizers?: readonly (TypedSignalArgumentNormalizer | undefined)[],
): string {
  if (typeof callback === "string") {
    return callback;
  }
  if (typeof callback !== "function") {
    throw new Error("JSB_TYPE_MISMATCH: typed signal callback requires a callbackId string or function.");
  }
  return registerTypedSignalCallback(callback, argumentNormalizers);
}

function normalizeTypedArgument(value: GodotTypedValue): GodotTypedValue {
  if (value instanceof TypedGodotObject) {
    return value.toNativeTypedObject();
  }
  if (value instanceof Vector2 || value instanceof Vector3 || value instanceof Color) {
    return value;
  }
  if (typeof value === "function" || hasGodotVariantEncoder(value)) {
    return normalizeBridgeArgument(value);
  }
  return value;
}

function normalizeBridgeArgument(value: GodotTypedValue): GodotVariant {
  if (typeof value === "function") {
    return {
      __godotType: "Callable",
      callbackId: registerTypedCallableCallback(value as GodotCallableFunction),
      argumentCount: Math.max(0, Math.min(4, value.length)),
    };
  }
  if (value instanceof TypedGodotObject) {
    return value.toVariant();
  }
  if (value instanceof Vector2 || value instanceof Vector3 || value instanceof Color) {
    return value.toGodotVariant();
  }
  if (hasGodotVariantEncoder(value)) {
    return normalizeBridgeArgument(value.toGodotVariant() as GodotTypedValue);
  }
  if (isNativeTypedGodotObject(value)) {
    const handle = readTypedObjectHandle(value);
    return {
      __godotType: "TypedObjectRef",
      handle: handle ?? 0,
      typedObjectHandle: handle,
      objectHandle: handle,
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeBridgeArgument(item as GodotTypedValue));
  }
  if (value && typeof value === "object") {
    const record: Record<string, GodotVariant> = {};
    for (const [key, item] of Object.entries(value)) {
      record[key] = normalizeBridgeArgument(item as GodotTypedValue);
    }
    return record;
  }
  return value;
}

function decodeBridgeResult(value: GodotVariant): GodotVariant {
  if (value && typeof value === "object") {
    const record = value as { ok?: unknown; value?: unknown; errorCode?: unknown; message?: unknown };
    if (record.ok === false) {
      throw new Error(String(record.message || record.errorCode || "JSB_TYPED_BRIDGE_CALL_FAILED"));
    }
    if (Object.prototype.hasOwnProperty.call(record, "value")) {
      return record.value;
    }
  }
  return value;
}

function requireSynchronousBridgeResult(value: GodotVariant | Promise<GodotVariant>, op: string): GodotVariant {
  if (value && typeof (value as { then?: unknown }).then === "function") {
    throw new Error(`JSB_ASYNC_BRIDGE_NOT_SUPPORTED: ${op} returned a Promise in a synchronous typed API call.`);
  }
  return decodeBridgeResult(value as GodotVariant);
}

export class TypedGodotObject {
  static readonly typedClassId: number = 0;
  readonly typedClassId: number;
  readonly typedObjectHandle: TypedObjectHandle;
  protected readonly bridge: NativeTypedBindingBridge;
  private readonly nativeObject?: NativeTypedGodotObject;

  constructor(
    bridge: NativeTypedBindingBridge,
    classId: number,
    objectHandle: TypedObjectHandle | NativeTypedGodotObject,
  ) {
    this.bridge = bridge;
    this.typedClassId = classId;
    if (typeof objectHandle === "number" || typeof objectHandle === "string") {
      this.nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      this.typedObjectHandle = objectHandle;
      return;
    }
    const bridgedHandle = readTypedObjectHandle(objectHandle);
    if (bridgedHandle !== undefined && !isNativeTypedGodotObject(objectHandle)) {
      this.nativeObject = bridge.wrapTypedObject(classId, bridgedHandle);
      this.typedObjectHandle = bridgedHandle;
      return;
    }
    if (!isNativeTypedGodotObject(objectHandle)) {
      throw new Error("JSB_TYPE_MISMATCH: typed Godot object requires a handle or native typed object.");
    }
    this.nativeObject = objectHandle;
    this.typedObjectHandle = readTypedObjectHandle(objectHandle) ?? 0;
  }

  protected callTypedMethod(methodId: number, args: readonly GodotTypedValue[] = []): GodotVariant {
    const typedArgs = args.map(normalizeTypedArgument);
    if (this.nativeObject) {
      return this.nativeObject.call(methodId, ...typedArgs);
    }
    return this.bridge.callTypedMethod(this.typedClassId, this.typedObjectHandle, methodId, typedArgs);
  }

  protected getDirectNativeObject(): NativeTypedGodotObject | undefined {
    return this.nativeObject;
  }

  protected callDirectTypedMethod(
    methodName: keyof NativeTypedGodotObject & string,
    methodId: number,
    args: readonly GodotTypedValue[] = [],
  ): GodotVariant {
    const typedArgs = args.map(normalizeTypedArgument);
    const direct = this.nativeObject
      ? (this.nativeObject as unknown as Record<string, unknown>)[methodName]
      : undefined;
    if (typeof direct === "function") {
      return direct.apply(this.nativeObject, typedArgs);
    }
    if (this.nativeObject) {
      return this.nativeObject.call(methodId, ...typedArgs);
    }
    return this.bridge.callTypedMethod(this.typedClassId, this.typedObjectHandle, methodId, typedArgs);
  }

  protected getTypedProperty(propertyId: number): GodotVariant {
    if (this.nativeObject?.getProperty) {
      return this.nativeObject.getProperty(propertyId);
    }
    return this.bridge.getTypedProperty(this.typedClassId, this.typedObjectHandle, propertyId);
  }

  protected getDirectTypedProperty(
    propertyName: keyof NativeTypedGodotObject & string,
    propertyId: number,
  ): GodotVariant {
    if (this.nativeObject && propertyName in this.nativeObject) {
      return (this.nativeObject as unknown as Record<string, GodotVariant>)[propertyName];
    }
    return this.getTypedProperty(propertyId);
  }

  protected setTypedProperty(propertyId: number, value: GodotTypedValue): GodotVariant {
    const typedValue = normalizeTypedArgument(value);
    if (this.nativeObject?.setProperty) {
      return this.nativeObject.setProperty(propertyId, typedValue);
    }
    return this.bridge.setTypedProperty(this.typedClassId, this.typedObjectHandle, propertyId, typedValue);
  }

  protected setDirectTypedProperty(
    propertyName: keyof NativeTypedGodotObject & string,
    propertyId: number,
    value: GodotTypedValue,
  ): GodotVariant {
    const typedValue = normalizeTypedArgument(value);
    if (this.nativeObject && propertyName in this.nativeObject) {
      (this.nativeObject as unknown as Record<string, GodotVariant>)[propertyName] = typedValue;
      return undefined;
    }
    return this.setTypedProperty(propertyId, typedValue);
  }

  protected connectTypedSignalById(
    signalId: number,
    callback: string | TypedSignalCallback,
    argumentNormalizers?: readonly (TypedSignalArgumentNormalizer | undefined)[],
  ): GodotVariant {
    const callbackId = toTypedSignalCallbackId(callback, argumentNormalizers);
    if (this.nativeObject?.connectSignal) {
      return this.nativeObject.connectSignal(signalId, callbackId);
    }
    return this.bridge.connectTypedSignal(this.typedClassId, this.typedObjectHandle, signalId, callbackId);
  }

  protected wrapTypedObject<T extends TypedGodotObject>(
    ctor: TypedGodotObjectConstructor<T>,
    value: GodotVariant,
  ): T {
    setGodotRuntimeBridge(this.bridge);
    const runtimeCtor = ctor as unknown as Function;
    if (value instanceof runtimeCtor) {
      return value as T;
    }
    if (typeof value === "number") {
      return constructTypedGodotObject(ctor, value);
    }
    if (isNativeTypedGodotObject(value)) {
      return constructTypedGodotObject(ctor, value);
    }
    const handle = readTypedObjectHandle(value);
    if (handle !== undefined) {
      return constructTypedGodotObject(ctor, handle);
    }
    throw new Error(`JSB_TYPE_MISMATCH: typed result cannot be wrapped as class ${ctor.typedClassId}.`);
  }

  protected normalizeTypedSignalPayload(value: GodotVariant): GodotVariant {
    return normalizeTypedSignalPayloadValue(
      value,
      (ctor, payload) => this.wrapTypedObject(ctor, payload),
      new WeakMap<object, GodotVariant>(),
    );
  }

  toNativeTypedObject(): NativeTypedGodotObject {
    return this.nativeObject ?? this.bridge.wrapTypedObject(this.typedClassId, this.typedObjectHandle);
  }

  toVariant(): {
    readonly __godotType: "TypedObjectRef";
    readonly handle: TypedObjectHandle;
    readonly typedObjectHandle: TypedObjectHandle;
    readonly objectHandle: TypedObjectHandle;
    readonly typedClassId: number;
    readonly classId: number;
  } {
    return {
      __godotType: "TypedObjectRef",
      handle: this.typedObjectHandle,
      typedObjectHandle: this.typedObjectHandle,
      objectHandle: this.typedObjectHandle,
      typedClassId: this.typedClassId,
      classId: this.typedClassId,
    };
  }
}

export interface GlobalTypedGodotNamespace {
  [className: string]: unknown;
  wrap(classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject;
  constructObject?(classId: number, className: string): NativeTypedGodotObject;
  freeObject?(objectHandle: TypedObjectHandle): void;
  queueFreeObject?(objectHandle: TypedObjectHandle): void;
  callSingletonTypedMethod?(
    classId: number,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant;
  callUtilityFunction?(functionId: number, args: readonly GodotTypedValue[]): GodotVariant;
}

export function createGodotBridgeTypedBindingBridge(
  bridge: GodotBridgeLike,
  options: GodotBridgeTypedBindingOptions = {},
): NativeTypedBindingBridge {
  const singletonTargets: Record<number, string> = {
    1006: "ResourceLoader",
    1024: "Engine",
    1025: "ProjectSettings",
    1026: "Input",
    1027: "Time",
    ...(options.singletonTargets ?? {}),
  };

  const callBridge = (op: string, params: Record<string, GodotVariant>): GodotVariant =>
    requireSynchronousBridgeResult(bridge.call(op, params), op);

  const wrapTypedObject = (classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject => ({
    objectHandle,
    typedObjectHandle: objectHandle,
    handle: objectHandle,
    call(methodId: number, ...args: readonly GodotTypedValue[]): GodotVariant {
      return callBridge("typed.object.call", {
        target: objectHandle,
        typedClassId: classId,
        classId,
        typedObjectHandle: objectHandle,
        objectHandle,
        methodId,
        args: args.map(normalizeBridgeArgument),
      });
    },
    getProperty(propertyId: number): GodotVariant {
      return callBridge("typed.object.get", {
        target: objectHandle,
        typedClassId: classId,
        classId,
        typedObjectHandle: objectHandle,
        objectHandle,
        propertyId,
      });
    },
    setProperty(propertyId: number, value: GodotTypedValue): GodotVariant {
      return callBridge("typed.object.set", {
        target: objectHandle,
        typedClassId: classId,
        classId,
        typedObjectHandle: objectHandle,
        objectHandle,
        propertyId,
        value: normalizeBridgeArgument(value),
      });
    },
    connectSignal(signalId: number, callbackId: string): GodotVariant {
      return callBridge("typed.object.connect_signal", {
        target: objectHandle,
        typedClassId: classId,
        classId,
        typedObjectHandle: objectHandle,
        objectHandle,
        signalId,
        callbackId,
      });
    },
  });

  return {
    directNativeObjectInstances: false,
    wrapTypedObject,
    constructObject(classId, className) {
      const constructed = callBridge("typed.object.construct", { classId, className });
      if (isNativeTypedGodotObject(constructed)) {
        return constructed;
      }
      const handle = readTypedObjectHandle(constructed);
      if (handle === undefined) {
        throw new Error(`JSB_TYPE_MISMATCH: typed constructor did not return a handle for ${className}.`);
      }
      return wrapTypedObject(classId, handle);
    },
    freeObject(objectHandle) {
      callBridge("typed.object.free", { objectHandle, typedObjectHandle: objectHandle, target: objectHandle });
    },
    queueFreeObject(objectHandle) {
      callBridge("typed.object.queue_free", { objectHandle, typedObjectHandle: objectHandle, target: objectHandle });
    },
    callTypedMethod(classId, objectHandle, methodId, args) {
      return wrapTypedObject(classId, objectHandle).call(methodId, ...args);
    },
    getTypedProperty(classId, objectHandle, propertyId) {
      return wrapTypedObject(classId, objectHandle).getProperty?.(propertyId);
    },
    setTypedProperty(classId, objectHandle, propertyId, value) {
      return wrapTypedObject(classId, objectHandle).setProperty?.(propertyId, value);
    },
    connectTypedSignal(classId, objectHandle, signalId, callbackId) {
      return wrapTypedObject(classId, objectHandle).connectSignal?.(signalId, callbackId);
    },
    callSingletonTypedMethod(classId, methodId, args) {
      const target = singletonTargets[classId] ?? String(classId);
      return callBridge("typed.object.call", {
        target,
        typedClassId: classId,
        classId,
        methodId,
        args: args.map(normalizeBridgeArgument),
      });
    },
    callUtilityFunction(functionId, args) {
      return callBridge("typed.utility.call", {
        functionId,
        args: args.map(normalizeBridgeArgument),
      });
    },
  };
}

export function createGlobalTypedBindingBridge(
  globalScope: { __jsbradgeTypedGodot?: GlobalTypedGodotNamespace } = globalThis as {
    __jsbradgeTypedGodot?: GlobalTypedGodotNamespace;
  },
): NativeTypedBindingBridge {
  const namespace = globalScope.__jsbradgeTypedGodot;
  if (!namespace || typeof namespace.wrap !== "function") {
    throw new Error("JSB_METHOD_NOT_BOUND: global __jsbradgeTypedGodot typed bridge is not installed.");
  }
  return {
    directNativeObjectInstances: true,
    wrapTypedObject(classId, objectHandle) {
      const object = namespace.wrap(classId, objectHandle);
      if (!isNativeTypedGodotObject(object)) {
        throw new Error("JSB_TYPE_MISMATCH: native typed bridge returned an invalid object wrapper.");
      }
      return object;
    },
    constructObject(classId, className) {
      const directConstructor = namespace[className] as (new () => NativeTypedGodotObject) | undefined;
      if (typeof directConstructor === "function") {
        const object = new directConstructor();
        if (!isNativeTypedGodotObject(object)) {
          throw new Error("JSB_TYPE_MISMATCH: native typed constructor returned an invalid object wrapper.");
        }
        return object;
      }
      if (typeof namespace.constructObject !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed object constructor is not installed.");
      }
      const object = namespace.constructObject(classId, className);
      if (!isNativeTypedGodotObject(object)) {
        throw new Error("JSB_TYPE_MISMATCH: native typed constructor returned an invalid object wrapper.");
      }
      return object;
    },
    freeObject(objectHandle) {
      if (typeof namespace.freeObject !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed object free is not installed.");
      }
      namespace.freeObject(objectHandle);
    },
    queueFreeObject(objectHandle) {
      if (typeof namespace.queueFreeObject !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed object queueFree is not installed.");
      }
      namespace.queueFreeObject(objectHandle);
    },
    callTypedMethod(classId, objectHandle, methodId, args) {
      return this.wrapTypedObject(classId, objectHandle).call(methodId, ...args);
    },
    getTypedProperty(classId, objectHandle, propertyId) {
      const object = this.wrapTypedObject(classId, objectHandle);
      if (typeof object.getProperty !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed property getter is not installed.");
      }
      return object.getProperty(propertyId);
    },
    setTypedProperty(classId, objectHandle, propertyId, value) {
      const object = this.wrapTypedObject(classId, objectHandle);
      if (typeof object.setProperty !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed property setter is not installed.");
      }
      return object.setProperty(propertyId, normalizeTypedArgument(value));
    },
    connectTypedSignal(classId, objectHandle, signalId, callbackId) {
      const object = this.wrapTypedObject(classId, objectHandle);
      if (typeof object.connectSignal !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed signal bridge is not installed.");
      }
      return object.connectSignal(signalId, callbackId);
    },
    callSingletonTypedMethod(classId, methodId, args) {
      if (typeof namespace.callSingletonTypedMethod !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed singleton method bridge is not installed.");
      }
      return namespace.callSingletonTypedMethod(classId, methodId, args.map(normalizeTypedArgument));
    },
    callUtilityFunction(functionId, args) {
      if (typeof namespace.callUtilityFunction !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed utility function bridge is not installed.");
      }
      return namespace.callUtilityFunction(functionId, args.map(normalizeTypedArgument));
    },
  };
}

export class MemoryTypedBindingBridge implements NativeTypedBindingBridge {
  readonly directNativeObjectInstances = false;
  private nextObjectHandle = 1;
  readonly calls: Array<{
    classId: number;
    methodId: number;
    objectHandle: TypedObjectHandle;
    args: readonly GodotTypedValue[];
  }> = [];
  readonly propertyGets: Array<{
    classId: number;
    propertyId: number;
    objectHandle: TypedObjectHandle;
  }> = [];
  readonly propertySets: Array<{
    classId: number;
    propertyId: number;
    objectHandle: TypedObjectHandle;
    value: GodotTypedValue;
  }> = [];
  readonly signalConnections: Array<{
    classId: number;
    signalId: number;
    objectHandle: TypedObjectHandle;
    callbackId: string;
  }> = [];
  readonly singletonCalls: Array<{
    classId: number;
    methodId: number;
    args: readonly GodotTypedValue[];
  }> = [];
  readonly utilityCalls: Array<{
    functionId: number;
    args: readonly GodotTypedValue[];
  }> = [];
  readonly constructedObjects: Array<{
    classId: number;
    className: string;
    objectHandle: TypedObjectHandle;
  }> = [];
  readonly freedObjects: TypedObjectHandle[] = [];
  readonly queuedFreeObjects: TypedObjectHandle[] = [];

  wrapTypedObject(classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject {
    return {
      objectHandle,
      call: (methodId: number, ...args: readonly GodotTypedValue[]) =>
        this.callTypedMethod(classId, objectHandle, methodId, args),
      getProperty: (propertyId: number) => this.getTypedProperty(classId, objectHandle, propertyId),
      setProperty: (propertyId: number, value: GodotTypedValue) =>
        this.setTypedProperty(classId, objectHandle, propertyId, value),
      connectSignal: (signalId: number, callbackId: string) =>
        this.connectTypedSignal(classId, objectHandle, signalId, callbackId),
    } as NativeTypedGodotObject;
  }

  constructObject(classId: number, className: string): NativeTypedGodotObject {
    const objectHandle = this.nextObjectHandle++;
    this.constructedObjects.push({ classId, className, objectHandle });
    return this.wrapTypedObject(classId, objectHandle);
  }

  freeObject(objectHandle: TypedObjectHandle): void {
    this.freedObjects.push(objectHandle);
  }

  queueFreeObject(objectHandle: TypedObjectHandle): void {
    this.queuedFreeObjects.push(objectHandle);
  }

  callTypedMethod(
    classId: number,
    objectHandle: TypedObjectHandle,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant {
    this.calls.push({ classId, methodId, objectHandle, args });
    return undefined;
  }

  getTypedProperty(classId: number, objectHandle: TypedObjectHandle, propertyId: number): GodotVariant {
    this.propertyGets.push({ classId, propertyId, objectHandle });
    return undefined;
  }

  setTypedProperty(
    classId: number,
    objectHandle: TypedObjectHandle,
    propertyId: number,
    value: GodotTypedValue,
  ): GodotVariant {
    this.propertySets.push({ classId, propertyId, objectHandle, value });
    return undefined;
  }

  connectTypedSignal(
    classId: number,
    objectHandle: TypedObjectHandle,
    signalId: number,
    callbackId: string,
  ): GodotVariant {
    this.signalConnections.push({ classId, signalId, objectHandle, callbackId });
    return undefined;
  }

  callSingletonTypedMethod(
    classId: number,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant {
    this.singletonCalls.push({ classId, methodId, args: args.map(normalizeTypedArgument) });
    return undefined;
  }

  callUtilityFunction(functionId: number, args: readonly GodotTypedValue[]): GodotVariant {
    this.utilityCalls.push({ functionId, args: args.map(normalizeTypedArgument) });
    return undefined;
  }
}

export function createMemoryTypedBindingBridge(): MemoryTypedBindingBridge {
  return new MemoryTypedBindingBridge();
}

export class GodotTypedApi {
  constructor(readonly bridge: NativeTypedBindingBridge = createGlobalTypedBindingBridge()) {
    setGodotRuntimeBridge(bridge);
  }

  wrapObject<T extends TypedGodotObject>(
    ctor: TypedGodotObjectConstructor<T>,
    objectHandle: TypedObjectHandle | NativeTypedGodotObject,
  ): T {
    setGodotRuntimeBridge(this.bridge);
    return constructTypedGodotObject(ctor, objectHandle);
  }
}
