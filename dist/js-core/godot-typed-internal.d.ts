interface TypedObjectMaterialization {
    readonly ctor: Function;
    readonly nativeObject: unknown;
    readonly classId?: number;
}
export declare function materializeTypedObject(ctor: Function, nativeObject: unknown, classId?: number): unknown;
export declare function peekTypedObjectMaterialization(ctor: Function): TypedObjectMaterialization | undefined;
export declare function beginTypedObjectInheritanceMaterialization(ctor: Function, nativeObject: unknown, classId: number): void;
export declare function finishTypedObjectMaterialization(ctor: Function): void;
export {};
