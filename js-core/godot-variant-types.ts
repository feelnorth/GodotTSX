import {
  AABB,
  Basis,
  Color,
  Plane,
  Projection,
  Quaternion,
  Rect2,
  Rect2i,
  Transform2D,
  Transform3D,
  Vector2,
  Vector2i,
  Vector3,
  Vector3i,
  Vector4,
  Vector4i,
  type GodotVariant,
} from "./godot-typed-api.js";
import type {
  GodotArray,
  GodotDictionary,
  PackedByteArray,
  PackedColorArray,
  PackedFloat32Array,
  PackedFloat64Array,
  PackedInt32Array,
  PackedInt64Array,
  PackedStringArray,
  PackedVector2Array,
  PackedVector3Array,
  PackedVector4Array,
} from "./godot-native-containers.js";

export type {
  GodotArray,
  GodotDictionary,
  PackedByteArray,
  PackedColorArray,
  PackedFloat32Array,
  PackedFloat64Array,
  PackedInt32Array,
  PackedInt64Array,
  PackedStringArray,
  PackedVector2Array,
  PackedVector3Array,
  PackedVector4Array,
} from "./godot-native-containers.js";
export type GodotHttpHeadersDictionary = GodotDictionary<string, string>;
export type GodotAudioTagsDictionary = GodotDictionary<string, string>;
export type GodotGraphEditConnectionDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    from_node?: string;
    from_port?: number;
    to_node?: string;
    to_port?: number;
    keep_alive?: boolean;
  }>;
export type GodotNavigationWaypointDetails2D = GodotDictionary<string, GodotVariant> &
  Readonly<{
    position?: Vector2;
    type?: number;
    rid?: RidVariant;
    owner?: GodotVariant;
  }>;
export type GodotNavigationWaypointDetails3D = GodotDictionary<string, GodotVariant> &
  Readonly<{
    position?: Vector3;
    type?: number;
    rid?: RidVariant;
    owner?: GodotVariant;
  }>;
export type GodotNavigationLinkDetails2D = GodotNavigationWaypointDetails2D &
  Readonly<{
    link_entry_position?: Vector2;
    link_exit_position?: Vector2;
    link_owner?: GodotVariant;
    link_rid?: RidVariant;
  }>;
export type GodotNavigationLinkDetails3D = GodotNavigationWaypointDetails3D &
  Readonly<{
    link_entry_position?: Vector3;
    link_exit_position?: Vector3;
    link_owner?: GodotVariant;
    link_rid?: RidVariant;
  }>;
export type GodotJsonRpcRequestDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    jsonrpc?: string;
    method: string;
    params: GodotVariant;
    id: GodotVariant;
  }>;
export type GodotJsonRpcResponseDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    jsonrpc?: string;
    result?: GodotVariant;
    error?: GodotVariant;
    id: GodotVariant;
  }>;
export type GodotJsonRpcNotificationDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    jsonrpc?: string;
    method: string;
    params: GodotVariant;
  }>;
export type GodotDateDictionary = GodotDictionary<string, number> &
  Readonly<{
    year: number;
    month: number;
    day: number;
    weekday?: number;
  }>;
export type GodotTimeDictionary = GodotDictionary<string, number> &
  Readonly<{
    hour: number;
    minute: number;
    second: number;
  }>;
export type GodotDateTimeDictionary = GodotDateDictionary & GodotTimeDictionary;
export type GodotTimeZoneDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    bias?: number;
    name?: string;
  }>;
export type GodotPropertyInfoDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    name: string;
    type: number;
    class_name?: string;
    hint?: number;
    hint_string?: string;
    usage?: number;
  }>;
export type GodotMethodArgumentInfoDictionary = GodotPropertyInfoDictionary &
  Readonly<{
    default_value?: GodotVariant;
  }>;
export type GodotMethodInfoDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    name: string;
    args?: GodotArray<GodotMethodArgumentInfoDictionary>;
    default_args?: GodotArray<GodotVariant>;
    flags?: number;
    id?: number;
    return?: GodotMethodArgumentInfoDictionary;
  }>;
export type GodotJavaMethodArgumentInfoDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    type: number;
    hint?: number;
    hint_string?: string;
  }>;
export type GodotJavaMethodInfoDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    name: string;
    id?: number;
    default_args?: GodotArray<GodotVariant>;
    flags?: number;
    args?: GodotArray<GodotJavaMethodArgumentInfoDictionary>;
    return_type?: GodotJavaMethodArgumentInfoDictionary;
  }>;
export type GodotAudioStreamParameterInfoDictionary = GodotPropertyInfoDictionary &
  Readonly<{
    default_value?: GodotVariant;
  }>;
export type GodotSignalInfoDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    name: string;
    args?: GodotArray<GodotMethodArgumentInfoDictionary>;
    default_args?: GodotArray<GodotVariant>;
    flags?: number;
  }>;
export type GodotSignalConnectionInfoDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    signal?: SignalVariant | GodotVariant;
    callable?: CallableVariant | GodotVariant;
    flags?: number;
  }>;
export type GodotPhysicsIntersection2D = GodotDictionary<string, GodotVariant> &
  Readonly<{
    collider?: GodotVariant;
    collider_id?: number;
    rid?: RidVariant;
    shape?: number;
  }>;
export type GodotPhysicsIntersection3D = GodotDictionary<string, GodotVariant> &
  Readonly<{
    collider?: GodotVariant;
    collider_id?: number;
    rid?: RidVariant;
    shape?: number;
  }>;
export type GodotPhysicsRayResult2D = GodotPhysicsIntersection2D &
  Readonly<{
    normal?: Vector2;
    position?: Vector2;
  }>;
export type GodotPhysicsRayResult3D = GodotPhysicsIntersection3D &
  Readonly<{
    face_index?: number;
    normal?: Vector3;
    position?: Vector3;
  }>;
export type GodotPhysicsRestInfo2D = GodotDictionary<string, GodotVariant> &
  Readonly<{
    collider_id?: number;
    linear_velocity?: Vector2;
    normal?: Vector2;
    point?: Vector2;
    rid?: RidVariant;
    shape?: number;
  }>;
export type GodotPhysicsRestInfo3D = GodotDictionary<string, GodotVariant> &
  Readonly<{
    collider_id?: number;
    linear_velocity?: Vector3;
    normal?: Vector3;
    point?: Vector3;
    rid?: RidVariant;
    shape?: number;
  }>;
export type GodotNetworkInterfaceDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    addresses?: PackedStringArray;
    friendly?: string;
    index?: number;
    name?: string;
  }>;
export type GodotTextToSpeechVoiceDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    id?: string;
    language?: string;
    name?: string;
  }>;
export type GodotVisualShaderNodeConnectionDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    from_node?: number;
    from_port?: number;
    to_node?: number;
    to_port?: number;
  }>;
export type GodotNamedInterfaceDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    id: number;
    name: string;
  }>;
export type GodotTextServerGlyphDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    start?: number;
    end?: number;
    repeat?: number;
    count?: number;
    flags?: number;
    offset?: Vector2;
    advance?: number;
    font_rid?: RidVariant;
    font_size?: number;
    index?: number;
  }>;
export type GodotTextServerFontSizeCacheInfoDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    size_px?: Vector2i;
    viewport_oversampling?: number;
    glyphs?: number;
    textures?: number;
    textures_size?: number;
  }>;
export type GodotAStarGridPointDataDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    id?: Vector2i;
    position?: Vector2;
    solid?: boolean;
    weight_scale?: number;
  }>;
export type GodotEngineCopyrightPartDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    files?: GodotArray<string>;
    copyright?: GodotArray<string>;
    license?: string;
  }>;
export type GodotEngineCopyrightInfoDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    name?: string;
    parts?: GodotArray<GodotEngineCopyrightPartDictionary>;
  }>;
export type GodotProjectGlobalClassDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    base?: string;
    class?: string;
    icon?: string;
    language?: string;
    path?: string;
  }>;
export type GodotDisplayServerFileDialogOptionDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    name?: string;
    values?: PackedStringArray;
    default?: number | boolean;
  }>;
export type GodotCodeCompletionOptionDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    kind?: number;
    display_text?: string;
    insert_text?: string;
    font_color?: Color;
    icon?: GodotVariant;
    location?: number;
    default_value?: GodotVariant;
  }>;
export type GodotScriptTemplateDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    inherit: string;
    name: string;
    description: string;
    content: string;
    id: string;
    origin: number;
  }>;
export type GodotScriptStackInfoDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    file: string;
    func: string;
    line: number;
  }>;
export type GodotScriptDocumentationArgumentDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    name?: string;
    type?: string;
    enumeration?: string;
    is_bitfield?: boolean;
    default_value?: string;
  }>;
export type GodotScriptDocumentationMethodDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    name?: string;
    return_type?: string;
    return_enum?: string;
    return_is_bitfield?: boolean;
    qualifiers?: string;
    description?: string;
    deprecated?: string;
    experimental?: string;
    keywords?: string;
    arguments?: GodotArray<GodotScriptDocumentationArgumentDictionary>;
    errors_returned?: GodotArray<number>;
  }>;
export type GodotScriptDocumentationConstantDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    name?: string;
    value?: string;
    is_value_valid?: boolean;
    type?: string;
    enumeration?: string;
    is_bitfield?: boolean;
    description?: string;
    deprecated?: string;
    experimental?: string;
    keywords?: string;
  }>;
export type GodotScriptDocumentationPropertyDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    name?: string;
    type?: string;
    enumeration?: string;
    is_bitfield?: boolean;
    description?: string;
    setter?: string;
    getter?: string;
    default_value?: string;
    overridden?: boolean;
    overrides?: string;
    deprecated?: string;
    experimental?: string;
    keywords?: string;
  }>;
export type GodotScriptDocumentationTutorialDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    link?: string;
    title?: string;
  }>;
export type GodotScriptDocumentationEnumDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    description?: string;
    deprecated?: string;
    experimental?: string;
  }>;
export type GodotScriptDocumentationThemeItemDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    name?: string;
    type?: string;
    data_type?: string;
    description?: string;
    deprecated?: string;
    experimental?: string;
    default_value?: string;
    keywords?: string;
  }>;
export type GodotScriptDocumentationClassDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    name?: string;
    inherits?: string;
    brief_description?: string;
    description?: string;
    tutorials?: GodotArray<GodotScriptDocumentationTutorialDictionary>;
    constructors?: GodotArray<GodotScriptDocumentationMethodDictionary>;
    methods?: GodotArray<GodotScriptDocumentationMethodDictionary>;
    operators?: GodotArray<GodotScriptDocumentationMethodDictionary>;
    signals?: GodotArray<GodotScriptDocumentationMethodDictionary>;
    constants?: GodotArray<GodotScriptDocumentationConstantDictionary>;
    enums?: GodotDictionary<string, GodotScriptDocumentationEnumDictionary>;
    properties?: GodotArray<GodotScriptDocumentationPropertyDictionary>;
    annotations?: GodotArray<GodotScriptDocumentationMethodDictionary>;
    theme_properties?: GodotArray<GodotScriptDocumentationThemeItemDictionary>;
    deprecated?: string;
    experimental?: string;
    is_script_doc?: boolean;
    script_path?: string;
    keywords?: string;
  }>;
export type GodotRenderingServerSurfaceLodDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    edge_length: number;
    index_data: PackedByteArray;
  }>;
export type GodotRenderingServerSurfaceDataDictionary = GodotDictionary<string, GodotVariant> &
  Readonly<{
    primitive: number;
    format: number | bigint;
    vertex_data: PackedByteArray;
    vertex_count: number;
    aabb: AABB;
    attribute_data?: PackedByteArray;
    skin_data?: PackedByteArray;
    index_data?: PackedByteArray;
    index_count?: number;
    uv_scale?: Vector4;
    lods?: GodotArray<GodotRenderingServerSurfaceLodDictionary>;
    bone_aabbs?: GodotArray<AABB>;
    blend_shape_data?: PackedByteArray;
    material?: RidVariant | GodotVariant;
  }>;
export type GodotBuiltinValue =
  | Vector2
  | Vector2i
  | Vector3
  | Vector3i
  | Vector4
  | Vector4i
  | Color
  | Rect2
  | Rect2i
  | AABB
  | Quaternion
  | Plane
  | Basis
  | Transform2D
  | Transform3D
  | Projection;

export {
  AABB,
  Basis,
  Plane,
  Projection,
  Quaternion,
  Rect2,
  Rect2i,
  Transform2D,
  Transform3D,
  Vector2i,
  Vector3i,
  Vector4,
  Vector4i,
};

export class CallableVariant {
  readonly __godotType = "Callable";

  constructor(
    readonly target: unknown,
    readonly method: string,
  ) {}

  toGodotVariant(): {
    readonly __godotType: "Callable";
    readonly target: GodotVariant;
    readonly method: string;
  } {
    return {
      __godotType: "Callable",
      target: this.target as GodotVariant,
      method: this.method,
    };
  }
}

export class NodePathVariant {
  readonly __godotType = "NodePath";

  constructor(readonly value = "") {}

  toGodotVariant(): { readonly __godotType: "NodePath"; readonly value: string } {
    return { __godotType: "NodePath", value: this.value };
  }
}

export class SignalVariant {
  readonly __godotType = "Signal";

  constructor(
    readonly target: unknown,
    readonly signalName: string,
  ) {}

  toGodotVariant(): {
    readonly __godotType: "Signal";
    readonly target: GodotVariant;
    readonly signalName: string;
  } {
    return {
      __godotType: "Signal",
      target: this.target as GodotVariant,
      signalName: this.signalName,
    };
  }
}

export class RidVariant {
  readonly __godotType = "RID";

  constructor(
    readonly id: bigint,
    readonly valid = true,
    readonly handle?: string,
  ) {}

  toGodotVariant(): {
    readonly __godotType: "RID";
    readonly id: bigint;
    readonly valid: boolean;
    readonly handle?: string;
  } {
    return {
      __godotType: "RID",
      id: this.id,
      valid: this.valid,
      ...(this.handle ? { handle: this.handle } : {}),
    };
  }
}

type NativeBuiltinFactoryRegistry = Readonly<Record<string, Function | undefined>>;

function attachNativeBuiltinPrototype(typeName: string, facadePrototype: object): void {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "__godottsxNativeContainerFactoriesV2");
  if (!descriptor || typeof descriptor.value !== "object" || descriptor.value === null) return;
  const registry = descriptor.value as NativeBuiltinFactoryRegistry;
  const factoryDescriptor = Object.getOwnPropertyDescriptor(registry, typeName);
  const factory = factoryDescriptor?.value;
  if (typeof factory !== "function") return;
  const prototypeDescriptor = Object.getOwnPropertyDescriptor(factory, "prototype");
  const nativePrototype = prototypeDescriptor?.value;
  if (typeof nativePrototype !== "object" || nativePrototype === null) {
    throw new Error(`JSB_NATIVE_BUILTIN_BACKEND_INVALID: ${typeName} native prototype is invalid.`);
  }
  Object.setPrototypeOf(nativePrototype, facadePrototype);
}

attachNativeBuiltinPrototype("NodePath", NodePathVariant.prototype);
attachNativeBuiltinPrototype("RID", RidVariant.prototype);
attachNativeBuiltinPrototype("Callable", CallableVariant.prototype);
attachNativeBuiltinPrototype("Signal", SignalVariant.prototype);
