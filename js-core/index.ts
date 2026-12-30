import "./generated/godot.full.generated.js";
import {
  AABB as _AABB,
  Basis as _Basis,
  Color as _Color,
  GodotTypedApi as _GodotTypedApi,
  Plane as _Plane,
  Projection as _Projection,
  Quaternion as _Quaternion,
  Rect2 as _Rect2,
  Rect2i as _Rect2i,
  Transform2D as _Transform2D,
  Transform3D as _Transform3D,
  TypedGodotObject as _TypedGodotObject,
  Vector2 as _Vector2,
  Vector2i as _Vector2i,
  Vector3 as _Vector3,
  Vector3i as _Vector3i,
  Vector4 as _Vector4,
  Vector4i as _Vector4i,
  createGlobalTypedBindingBridge as _createGlobalTypedBindingBridge,
  createMemoryTypedBindingBridge as _createMemoryTypedBindingBridge,
} from "./godot-typed-api.js";
import {
  GodotBehaviour as _GodotBehaviour,
  GodotBehaviourRegistry as _GodotBehaviourRegistry,
  GodotJsBehaviourHost as _GodotJsBehaviourHost,
  GodotObjectRef as _GodotObjectRef,
  createDefaultGodotBehaviourContext as _createDefaultGodotBehaviourContext,
  createGodotBehaviourContext as _createGodotBehaviourContext,
  toGodotVariant as _behaviourToGodotVariant,
  vector3 as _vector3,
  wrapGodotObject as _wrapGodotObject,
} from "./behaviour-runtime.js";

export const AABB = _AABB;
export type AABB = _AABB;
export const Basis = _Basis;
export type Basis = _Basis;
export const Color = _Color;
export type Color = _Color;
export const GodotTypedApi = _GodotTypedApi;
export type GodotTypedApi = _GodotTypedApi;
export const Plane = _Plane;
export type Plane = _Plane;
export const Projection = _Projection;
export type Projection = _Projection;
export const Quaternion = _Quaternion;
export type Quaternion = _Quaternion;
export const Rect2 = _Rect2;
export type Rect2 = _Rect2;
export const Rect2i = _Rect2i;
export type Rect2i = _Rect2i;
export const Transform2D = _Transform2D;
export type Transform2D = _Transform2D;
export const Transform3D = _Transform3D;
export type Transform3D = _Transform3D;
export const TypedGodotObject = _TypedGodotObject;
export type TypedGodotObject = _TypedGodotObject;
export const Vector2 = _Vector2;
export type Vector2 = _Vector2;
export const Vector2i = _Vector2i;
export type Vector2i = _Vector2i;
export const Vector3 = _Vector3;
export type Vector3 = _Vector3;
export const Vector3i = _Vector3i;
export type Vector3i = _Vector3i;
export const Vector4 = _Vector4;
export type Vector4 = _Vector4;
export const Vector4i = _Vector4i;
export type Vector4i = _Vector4i;
export const createGlobalTypedBindingBridge = _createGlobalTypedBindingBridge;
export const createMemoryTypedBindingBridge = _createMemoryTypedBindingBridge;

export const GodotBehaviour = _GodotBehaviour;
export type GodotBehaviour<
  TNode = _GodotObjectRef,
  TSignals extends Record<string, readonly unknown[]> = Record<string, readonly unknown[]>,
> = _GodotBehaviour<TNode, TSignals>;
export const GodotBehaviourRegistry = _GodotBehaviourRegistry;
export type GodotBehaviourRegistry = _GodotBehaviourRegistry;
export const GodotJsBehaviourHost = _GodotJsBehaviourHost;
export type GodotJsBehaviourHost = _GodotJsBehaviourHost;
export const GodotObjectRef = _GodotObjectRef;
export type GodotObjectRef = _GodotObjectRef;
export const createDefaultGodotBehaviourContext = _createDefaultGodotBehaviourContext;
export const createGodotBehaviourContext = _createGodotBehaviourContext;
export const behaviourToGodotVariant = _behaviourToGodotVariant;
export const vector3 = _vector3;
export const wrapGodotObject = _wrapGodotObject;

export * from "./generated/godot.full.public.js";
export * from "./godot-typed-api.js";
export * from "./godot-variant-types.js";
export * from "./godot-native-containers.js";
export * from "./godot-runtime-context.js";
export * from "./worker-runtime.js";
export * from "./struct-view.js";
export * from "./hot-update.js";
export * from "./asset-bundle.js";
export * from "./async-module-loader.js";
export * from "./generated/godot.typed.ids.js";
export * from "./generated/godot.typed.generated.js";
export type {
  BuiltinGodotInputAction,
  FastMethodOptions,
  GdClassMetadataEntry,
  GdClassOptions,
  GdExportOptions,
  GdExportPrimitiveType,
  GdExportType,
  GdLifecycleName,
  GdSignalArgSpec,
  GdSignalArgType,
  GodotBehaviourClass,
  GodotBehaviourContext,
  GodotBehaviourContextOptions,
  GodotBehaviourEvent,
  GodotClassName,
  GodotScriptConstructor,
  GodotJsBehaviourFactory,
  GodotJsBehaviourFactoryMap,
  GodotJsBehaviourInstance,
  GodotTsEditorHostBridge,
  GodotVariantInput,
  GodotTSXProjectTypes,
  ProjectInputAction,
  ProjectNodePath,
  ProjectResPath,
} from "./behaviour-runtime.js";
export {
  GodotTsEditorPlugin,
  GodotTsInspectorPlugin,
  asScript,
  assertFast,
  fast,
  gdclass,
  gdcomp,
  gdexport,
  gdnode,
  gdsignal,
  gdtool,
  getGdClassMetadata,
  getRegisteredEditorPlugins,
  hotpath,
  registerEditorPlugin,
} from "./behaviour-runtime.js";

export { NOTIFICATION_PREDELETE } from "./behaviour-runtime.js";
